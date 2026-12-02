import { useMemo, useState } from "react";
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, BarChart3, Blocks, ExternalLink, Fuel, LoaderCircle, Search, ShieldCheck, TriangleAlert, Wallet } from "lucide-react";
import { formatUnits, isAddress } from "ethers";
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
    try {
      const [txs, transfers] = await Promise.all([
        fetchPages(`${address}/transactions`),
        fetchPages(`${address}/token-transfers`)
      ]);
      setTransactions(txs);
      setTokenTransfers(transfers);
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
      <p>Enter any public Base address. The auditor will retrieve its indexed transaction history and token transfers automatically.</p>
    </section>}

    {status === "loading" && <section className="auditor-empty">
      <LoaderCircle className="spin" size={30}/><h2>Analyzing wallet…</h2>
      <p>Fetching public transactions and token transfers from Blockscout. This may take a moment.</p>
    </section>}

    {status === "done" && <>
      <section className="auditor-results-heading">
        <div><span className="section-kicker">AUDIT SUBJECT</span><strong>{shortAddress(address)}</strong></div>
        <a href={`${EXPLORER}/address/${address}`} target="_blank" rel="noreferrer">Open explorer <ExternalLink size={13}/></a>
      </section>
      <section className="auditor-metric-grid">
        <div className="auditor-metric"><span>Native received</span><strong>{formatAmount(metrics.incoming)} ETH</strong><small><ArrowDownLeft size={13}/> Incoming transfers</small></div>
        <div className="auditor-metric"><span>Native sent</span><strong>{formatAmount(metrics.outgoing)} ETH</strong><small><ArrowUpRight size={13}/> Outgoing transfers</small></div>
        <div className="auditor-metric"><span>Gas fees</span><strong>{formatAmount(metrics.gas, 18, 7)} ETH</strong><small><Fuel size={13}/> Calculated from gas used × price</small></div>
        <div className="auditor-metric"><span>Net native flow*</span><strong>{formatAmount(metrics.netNative)} ETH</strong><small><BarChart3 size={13}/> Received − sent − gas</small></div>
      </section>
      <section className="auditor-two-col">
        <div className="auditor-panel">
          <span className="section-kicker">TRANSACTION HEALTH</span>
          <div className="auditor-health"><strong>{transactions.length}</strong><span>transactions loaded</span></div>
          <div className="auditor-health-split"><span className="health-good">✓ {metrics.successful} successful</span><span className="health-bad">! {metrics.failed} failed</span></div>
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
          <div className={tx.status === "ok" ? "tx-status good" : "tx-status bad"}>{tx.status === "ok" ? "✓" : "!"}</div>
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
