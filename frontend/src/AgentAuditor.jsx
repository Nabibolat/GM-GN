import { useMemo, useState } from "react";
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, BarChart3, Blocks, ExternalLink, Fuel, LoaderCircle, Search, ShieldCheck, TriangleAlert, Wallet } from "lucide-react";
import { Contract, formatUnits, id, isAddress, JsonRpcProvider, zeroPadValue } from "ethers";
import "./AgentAuditor.css";

const EXPLORER = "https://base.blockscout.com";
const SAMPLE_ADDRESS = "";

function shortAddress(value) {
  return value ? `${value.slice(0, 8)}…${value.slice(-6)}` : "—";
}

function formatAmount(value, decimals = 18, maxFraction = 5) {
  try {
    const formatted = formatUnits(BigInt(value || "0"), decimals);
    const [whole, fraction = ""] = formatted.split(".");
    const trimmed = fraction.slice(0, maxFraction).replace(/0+$/, "");
    return trimmed ? `${whole}.${trimmed}` : whole;
  } catch {
    return "0";
  }
}

const BASE_RPC = "https://mainnet.base.org";
const ERC20_ABI = ["function symbol() view returns (string)", "function decimals() view returns (uint8)"];
async function fetchRpcFallback(address) {
  const provider = new JsonRpcProvider(BASE_RPC, 8453);
  const network = await provider.getNetwork();
  if (Number(network.chainId) !== 8453) throw new Error("Публичный RPC вернул неожиданную сеть.");
  const latestBlock = await provider.getBlockNumber();
  const nativeFromBlock = Math.max(0, latestBlock - 49);
  const tokenFromBlock = Math.max(0, latestBlock - 499);
  const topicAddress = zeroPadValue(address, 32).toLowerCase();
  const blocks = [];
  for (let start = nativeFromBlock; start <= latestBlock; start += 10) {
    const end = Math.min(start + 9, latestBlock);
    const batch = await Promise.all(Array.from({ length: end - start + 1 }, (_, i) => provider.getBlock(start + i, true)));
    blocks.push(...batch.filter(Boolean));
  }
  const transactions = blocks.flatMap((block) => (block.prefetchedTransactions || []).filter((tx) => tx.from?.toLowerCase() === address.toLowerCase() || tx.to?.toLowerCase() === address.toLowerCase()).map((tx) => ({
    hash: tx.hash, from: { hash: tx.from }, to: tx.to ? { hash: tx.to } : null, value: tx.value.toString(), gas_used: "0", gas_price: (tx.gasPrice || 0n).toString(), status: "unknown", method: tx.data && tx.data !== "0x" ? "Contract interaction" : "Native transfer", timestamp: new Date(Number(block.timestamp) * 1000).toISOString()
  })));
  const transferTopic = id("Transfer(address,address,uint256)");
  const [incoming, outgoing] = await Promise.all([
    provider.getLogs({ fromBlock: tokenFromBlock, toBlock: latestBlock, topics: [transferTopic, null, topicAddress] }),
    provider.getLogs({ fromBlock: tokenFromBlock, toBlock: latestBlock, topics: [transferTopic, topicAddress] })
  ]);
  const uniqueLogs = new Map();
  [...incoming, ...outgoing].forEach((log) => uniqueLogs.set(log.transactionHash + ":" + log.index, log));
  const parsed = [...uniqueLogs.values()].map((log) => ({ log, from: "0x" + log.topics[1].slice(-40), to: "0x" + log.topics[2].slice(-40), value: BigInt(log.data) }));
  const tokenAddresses = [...new Set(parsed.map((x) => x.log.address.toLowerCase()))];
  const metadata = new Map();
  await Promise.all(tokenAddresses.map(async (token) => {
    const contract = new Contract(token, ERC20_ABI, provider);
    const [symbol, decimals] = await Promise.all([contract.symbol().catch(() => token.slice(0, 8)), contract.decimals().catch(() => 18)]);
    metadata.set(token, { symbol: String(symbol), decimals: Number(decimals), address_hash: token });
  }));
  const tokenTransfers = parsed.map((x) => ({ token: metadata.get(x.log.address.toLowerCase()), from: { hash: x.from }, to: { hash: x.to }, total: { value: x.value.toString() }, transaction_hash: x.log.transactionHash }));
  return { transactions, tokenTransfers, range: { nativeFromBlock, tokenFromBlock, latestBlock } };
}

async function fetchPages(path, maxPages = 4) {
  const all = [];
  let params = null;
  for (let page = 0; page < maxPages; page += 1) {
    const query = new URLSearchParams({ ...(params || {}), ...(page === 0 ? { page_size: "50" } : {}) });
    const response = await fetch(`${EXPLORER}/api/v2/addresses/${path}${query.toString() ? `?${query}` : ""}`);
    if (!response.ok) throw new Error(`Blockscout вернул HTTP ${response.status}`);
    const data = await response.json();
    all.push(...(data.items || []));
    params = data.next_page_params;
    if (!params || !data.items?.length) break;
  }
  return all;
}

export default function AgentAuditor({ onBack }) {
  const [address, setAddress] = useState(SAMPLE_ADDRESS);
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");
  const [transactions, setTransactions] = useState([]);
  const [tokenTransfers, setTokenTransfers] = useState([]);
  const [dataSource, setDataSource] = useState(null);

  const metrics = useMemo(() => {
    const txs = transactions;
    let incoming = 0n;
    let outgoing = 0n;
    let gas = 0n;
    let failed = 0;
    let successful = 0;
    for (const tx of txs) {
      const from = tx.from?.hash?.toLowerCase();
      const to = tx.to?.hash?.toLowerCase();
      const value = BigInt(tx.value || "0");
      if (to === address.toLowerCase()) incoming += value;
      if (from === address.toLowerCase()) outgoing += value;
      if (from === address.toLowerCase()) gas += BigInt(tx.gas_used || "0") * BigInt(tx.gas_price || "0");
      if (tx.status === "ok") successful += 1;
      else if (tx.status === "error") failed += 1;
    }
    const tokenTotals = new Map();
    for (const transfer of tokenTransfers) {
      const symbol = transfer.token?.symbol || "Unknown";
      const decimals = Number(transfer.token?.decimals ?? 18);
      const contract = (transfer.token?.address_hash || transfer.token?.address || "").toLowerCase();
      const tokenKey = contract || `${symbol}:${decimals}`;
      const raw = BigInt(transfer.total?.value || "0");
      const from = transfer.from?.hash?.toLowerCase();
      const to = transfer.to?.hash?.toLowerCase();
      const direction = to === address.toLowerCase() ? "in" : from === address.toLowerCase() ? "out" : "other";
      if (direction === "other") continue;
      const item = tokenTotals.get(tokenKey) || { symbol, in: 0n, out: 0n, decimals, contract };
      item[direction] += raw;
      tokenTotals.set(tokenKey, item);
    }
    return { incoming, outgoing, gas, failed, successful, netNative: incoming - outgoing - gas, tokenTotals: [...tokenTotals.entries()] };
  }, [transactions, tokenTransfers, address]);

  async function analyze(event) {
    event.preventDefault();
    if (!isAddress(address)) { setError("Введите корректный EVM-адрес, начинающийся с 0x."); return; }
    setStatus("loading");
    setError("");
    setTransactions([]);
    setTokenTransfers([]);
    setDataSource(null);
    try {
      try {
        const [txs, transfers] = await Promise.all([fetchPages(`${address}/transactions`), fetchPages(`${address}/token-transfers`)]);
        setTransactions(txs);
        setTokenTransfers(transfers);
        setDataSource({ kind: "Blockscout", detail: "Индексированная выборка: до 200 транзакций и 200 token transfers." });
      } catch (blockscoutError) {
        const fallback = await fetchRpcFallback(address);
        setTransactions(fallback.transactions);
        setTokenTransfers(fallback.tokenTransfers);
        setDataSource({ kind: "Public Base RPC", detail: "Нативные транзакции: блоки " + fallback.range.nativeFromBlock + "–" + fallback.range.latestBlock + " (последние 50 блоков). ERC-20 Transfer events: блоки " + fallback.range.tokenFromBlock + "–" + fallback.range.latestBlock + " (последние 500 блоков). Blockscout недоступен: " + (blockscoutError?.message || "ошибка источника") });
      }
      setStatus("done");
    } catch (err) {
      setError(err?.message || "Не удалось получить публичные данные Base.");
      setStatus("error");
    }
  }

  return <main className="app auditor-app">
    <header className="topbar auditor-topbar">
      <button className="auditor-back" onClick={onBack}><ArrowLeft size={16}/> GM-GN</button>
      <div className="auditor-brand"><span>◈</span> AGENT AUDITOR</div>
      <span className="auditor-readonly"><ShieldCheck size={14}/> READ-ONLY</span>
    </header>

    <section className="auditor-hero">
      <div className="eyebrow">ON-CHAIN FINANCIAL INTELLIGENCE</div>
      <h1>Agent <span>Financial Audit.</span></h1>
      <p className="intro">Understand what a wallet spends, receives and does on Base.</p>
    </section>

    <section className="auditor-search-card">
      <form onSubmit={analyze}>
        <label htmlFor="auditor-address">WALLET ADDRESS</label>
        <div className="auditor-input-row">
          <Wallet size={18}/>
          <input id="auditor-address" value={address} onChange={(e) => setAddress(e.target.value.trim())} placeholder="0x…" spellCheck="false" autoComplete="off"/>
          <button type="submit" disabled={status === "loading"}>{status === "loading" ? <LoaderCircle className="spin" size={17}/> : <Search size={17}/>} Analyze</button>
        </div>
      </form>
      <div className="auditor-source-row"><span><i/> Base Mainnet · Chain ID 8453</span><span>Public data only · No wallet connection</span></div>
      {error && <div className="auditor-error"><TriangleAlert size={16}/>{error}</div>}
    </section>

    {status === "idle" && <section className="auditor-empty">
      <div className="auditor-empty-icon"><Blocks size={28}/></div>
      <h2>Ready to audit</h2>
      <p>Enter a public Base address. Blockscout is the primary indexed source; if it is unavailable, the auditor attempts a limited read-only scan through the public Base RPC.</p>
    </section>}

    {status === "loading" && <section className="auditor-empty">
      <LoaderCircle className="spin" size={30}/><h2>Analyzing wallet…</h2>
      <p>Trying indexed Blockscout data first, then a bounded public Base RPC scan if needed.</p>
    </section>}

    {status === "done" && <>
      <section className="auditor-results-heading">
        <div><span className="section-kicker">AUDIT SUBJECT</span><strong>{shortAddress(address)}</strong></div>
        <a href={`${EXPLORER}/address/${address}`} target="_blank" rel="noreferrer">Open explorer <ExternalLink size={13}/></a>
      </section>
      {dataSource && <section className="auditor-caveat"><ShieldCheck size={17}/><div><strong>Data source: {dataSource.kind}</strong><p>{dataSource.detail}</p>{dataSource.kind === "Public Base RPC" && <p>Резервная выборка неполная: фактический gas и статусы транзакций не рассчитываются; нативные переводы ищутся только в указанном окне. Это не полная история кошелька.</p>}</div></section>}
      <section className="auditor-metric-grid">
        <div className="auditor-metric"><span>Native received</span><strong>{formatAmount(metrics.incoming)} ETH</strong><small><ArrowDownLeft size={13}/> Incoming transfers</small></div>
        <div className="auditor-metric"><span>Native sent</span><strong>{formatAmount(metrics.outgoing)} ETH</strong><small><ArrowUpRight size={13}/> Outgoing transfers</small></div>
        <div className="auditor-metric"><span>Gas fees</span><strong>{dataSource?.kind === "Public Base RPC" ? "N/A" : `${formatAmount(metrics.gas, 18, 7)} ETH`}</strong><small><Fuel size={13}/> {dataSource?.kind === "Public Base RPC" ? "Receipts not fetched in fallback" : "Calculated from gas used × price"}</small></div>
        <div className="auditor-metric"><span>{dataSource?.kind === "Public Base RPC" ? "Net native flow before gas" : "Net native flow*"}</span><strong>{formatAmount(metrics.netNative)} ETH</strong><small><BarChart3 size={13}/> {dataSource?.kind === "Public Base RPC" ? "Received − sent; gas unavailable" : "Received − sent − gas"}</small></div>
      </section>
      <section className="auditor-two-col">
        <div className="auditor-panel">
          <span className="section-kicker">TRANSACTION HEALTH</span>
          <div className="auditor-health"><strong>{transactions.length}</strong><span>transactions loaded</span></div>
          <div className="auditor-health-split">{dataSource?.kind === "Public Base RPC" ? <span>Transaction receipts/status: not fetched</span> : <><span className="health-good">✓ {metrics.successful} successful</span><span className="health-bad">! {metrics.failed} failed</span></>}</div>
          <p>Indexed sample: up to 200 transactions and 200 token transfers. This is not guaranteed to be the wallet's complete lifetime history.</p>
        </div>
        <div className="auditor-panel">
          <span className="section-kicker">TOKEN TRANSFERS</span>
          {metrics.tokenTotals.length ? <div className="auditor-token-list">{metrics.tokenTotals.slice(0, 6).map(([tokenKey, values]) => <div key={tokenKey}><strong>{values.symbol}{values.contract ? ` · ${shortAddress(values.contract)}` : ""}</strong><span>+{formatAmount(values.in, values.decimals)} / −{formatAmount(values.out, values.decimals)}</span></div>)}</div> : <p>No token transfer records in the retrieved sample.</p>}
        </div>
      </section>
      <section className="auditor-panel auditor-activity">
        <div className="auditor-panel-title"><div><span className="section-kicker">LATEST ACTIVITY</span><h2>Transactions</h2></div><span>{transactions.length} records</span></div>
        {transactions.slice(0, 12).map((tx) => <div className="auditor-tx-row" key={tx.hash}>
          <div className={tx.status === "ok" ? "tx-status good" : tx.status === "error" ? "tx-status bad" : "tx-status"}>{tx.status === "ok" ? "✓" : tx.status === "error" ? "!" : "·"}</div>
          <div className="tx-main"><strong>{tx.method || (tx.to ? "Contract interaction" : "Contract creation")}</strong><span>{shortAddress(tx.hash)} · {tx.timestamp ? new Date(tx.timestamp).toLocaleString() : "Time unavailable"}</span></div>
          <div className="tx-value">{formatAmount(BigInt(tx.value || "0"), 18, 6)} ETH<a href={`${EXPLORER}/tx/${tx.hash}`} target="_blank" rel="noreferrer"><ExternalLink size={12}/></a></div>
        </div>)}
        {!transactions.length && <p>No transactions were returned for this address.</p>}
      </section>
      <section className="auditor-caveat"><TriangleAlert size={17}/><div><strong>Important: this is not yet a full ROI calculation.</strong><p>*Net native flow is an accounting summary of the retrieved sample, not profit. Token amounts are shown separately without USD pricing. Swaps, internal transactions, DeFi positions, self-transfers and business outcomes require additional decoding and attribution before a reliable P&amp;L can be reported.</p></div></section>
    </>}

    <footer><span>GM-GN · AGENT AUDITOR</span><span>PUBLIC DATA · READ-ONLY</span></footer>
  </main>;
}
