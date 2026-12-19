import { useEffect, useState } from "react";
import { JsonRpcProvider, formatEther, formatUnits, isAddress } from "ethers";
import { Search, RefreshCw, ExternalLink, Wallet, Clock3, Activity, ShieldCheck, AlertCircle } from "lucide-react";

const CHAINS = [
  { id: 8453, name: "Base", type: "Mainnet", symbol: "ETH", rpc: "https://mainnet.base.org", explorer: "https://basescan.org", historyApiBase: null, historyNote: "Для Base нужен серверный прокси с API-ключом Blockscout/BaseScan. Ключ нельзя безопасно встраивать в публичный frontend.", color: "#315eea" },
  { id: 4441, name: "LitVM LiteForge", type: "Testnet", symbol: "zkLTC", rpc: "https://rpc.testnet.liteforge.zeeve.net/", explorer: "https://explorer.testnet.liteforge.zeeve.net", historyApiBase: "https://explorer.testnet.liteforge.zeeve.net/api/v2", color: "#7a62d8" },
  { id: 91342, name: "GIWA Sepolia", type: "Testnet", symbol: "ETH", rpc: "https://sepolia-rpc.giwa.io", explorer: "https://sepolia-explorer.giwa.io", historyApiBase: "https://sepolia-explorer.giwa.io/api/v2", color: "#269c75" }
];

function short(value) { return value ? value.slice(0, 6) + "…" + value.slice(-4) : ""; }
function amount(value) {
  const n = Number(formatEther(value));
  return n.toLocaleString(undefined, { maximumFractionDigits: 6 });
}

export default function WalletIntelligence({ connectedAccount = "" }) {
  const [address, setAddress] = useState(connectedAccount);
  const [chainId, setChainId] = useState(8453);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [checkedAt, setCheckedAt] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [nextPage, setNextPage] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyUnavailable, setHistoryUnavailable] = useState("");
  const [feedTransactions, setFeedTransactions] = useState([]);
  const [feedCursors, setFeedCursors] = useState({});
  const [feedErrors, setFeedErrors] = useState({});
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedChainFilter, setFeedChainFilter] = useState("all");
  const [feedDirectionFilter, setFeedDirectionFilter] = useState("all");
  const [tokenTransfers, setTokenTransfers] = useState([]);
  const [tokenCursors, setTokenCursors] = useState({});
  const [tokenErrors, setTokenErrors] = useState({});
  const [tokenLoading, setTokenLoading] = useState(false);
  const [historyTab, setHistoryTab] = useState("activity");
  const chain = CHAINS.find(item => item.id === chainId);

  useEffect(() => { if (connectedAccount) setAddress(connectedAccount); }, [connectedAccount]);

  async function checkWallet(event) {
    event?.preventDefault();
    setError("");
    setResult(null);
    setTransactions([]);
    setNextPage(null);
    setHistoryError("");
    setHistoryUnavailable("");
    setFeedTransactions([]);
    setFeedCursors({});
    setFeedErrors({});
    setTokenTransfers([]);
    setTokenCursors({});
    setTokenErrors({});
    if (!isAddress(address.trim())) {
      setError("Введите корректный EVM-адрес, начинающийся с 0x.");
      return;
    }
    const selected = CHAINS.find(item => item.id === chainId);
    setLoading(true);
    const provider = new JsonRpcProvider(selected.rpc, selected.id, { staticNetwork: true });
    try {
      const [balance, nonce, blockNumber, code] = await Promise.all([
        provider.getBalance(address.trim()),
        provider.getTransactionCount(address.trim()),
        provider.getBlockNumber(),
        provider.getCode(address.trim())
      ]);
      setResult({
        balance: amount(balance),
        nonce,
        blockNumber,
        accountType: code && code !== "0x" ? "Smart contract" : "EOA / externally owned account",
        chain: selected
      });
      setCheckedAt(new Date());
      await loadMultichainHistory(address.trim());
    } catch (e) {
      setError(e?.shortMessage || e?.message || "Не удалось получить данные RPC. Попробуйте позже.");
    } finally {
      provider.destroy();
      setLoading(false);
    }
  }

  async function fetchChainTransactions(selected, walletAddress, cursor = null) {
    if (!selected.historyApiBase) return { chainId: selected.id, items: [], cursor: null, error: selected.historyNote || "Исторический API не настроен." };
    try {
      const query = cursor ? "?" + new URLSearchParams(cursor).toString() : "";
      const response = await fetch(selected.historyApiBase + "/addresses/" + walletAddress + "/transactions" + query, { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("Explorer API вернул HTTP " + response.status);
      const payload = await response.json();
      if (!Array.isArray(payload.items)) throw new Error("Неожиданный формат ответа Explorer API.");
      return { chainId: selected.id, items: payload.items.map(tx => ({ ...tx, chainId: selected.id, chainName: selected.name, symbol: selected.symbol, explorer: selected.explorer, incoming: tx.to?.hash?.toLowerCase() === walletAddress.toLowerCase(), outgoing: tx.from?.hash?.toLowerCase() === walletAddress.toLowerCase() })), cursor: payload.next_page_params || null, error: "" };
    } catch (e) {
      return { chainId: selected.id, items: [], cursor: null, error: e?.message || "Не удалось получить историю. Возможны ограничения API или CORS." };
    }
  }

  async function fetchChainTokenTransfers(selected, walletAddress, cursor = null) {
    if (!selected.historyApiBase) return { chainId: selected.id, items: [], cursor: null, error: selected.historyNote || "Token transfer API не настроен." };
    try {
      const query = cursor ? "?" + new URLSearchParams(cursor).toString() : "";
      const response = await fetch(selected.historyApiBase + "/addresses/" + walletAddress + "/token-transfers" + query, { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("Token API вернул HTTP " + response.status);
      const payload = await response.json();
      if (!Array.isArray(payload.items)) throw new Error("Неожиданный формат token-transfer API.");
      return { chainId: selected.id, items: payload.items.map(item => ({
        ...item,
        chainId: selected.id,
        chainName: selected.name,
        explorer: selected.explorer,
        incoming: item.to?.hash?.toLowerCase() === walletAddress.toLowerCase(),
        outgoing: item.from?.hash?.toLowerCase() === walletAddress.toLowerCase()
      })), cursor: payload.next_page_params || null, error: "" };
    } catch (e) {
      return { chainId: selected.id, items: [], cursor: null, error: e?.message || "Не удалось получить token transfers. Возможны ограничения API или CORS." };
    }
  }

  async function loadMultichainTokenTransfers(walletAddress, cursors = null, append = false) {
    setTokenLoading(true);
    const results = await Promise.all(CHAINS.map(selected => append && !cursors?.[selected.id]
      ? Promise.resolve({ chainId: selected.id, items: [], cursor: undefined, error: "", skipped: true })
      : fetchChainTokenTransfers(selected, walletAddress, cursors?.[selected.id] || null)));
    const additions = results.flatMap(result => result.items);
    setTokenTransfers(current => {
      const combined = append ? [...current, ...additions] : additions;
      const unique = new Map();
      combined.forEach(item => unique.set(item.chainId + ":" + (item.transaction_hash || item.tx_hash) + ":" + (item.log_index ?? item.index ?? "") + ":" + (item.token?.address?.hash || item.token?.address || ""), item));
      return [...unique.values()].sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
    });
    setTokenCursors(current => {
      const next = { ...(append ? current : {}) };
      results.forEach(result => { if (result.skipped) return; if (result.cursor) next[result.chainId] = result.cursor; else delete next[result.chainId]; });
      return next;
    });
    setTokenErrors(Object.fromEntries(results.filter(result => result.error).map(result => [result.chainId, result.error])));
    setTokenLoading(false);
  }

  function loadMoreTokenTransfers() {
    if (Object.keys(tokenCursors).length && !tokenLoading) loadMultichainTokenTransfers(address.trim(), tokenCursors, true);
  }

  async function loadMultichainHistory(walletAddress, cursors = null, append = false) {
    setFeedLoading(true);
    const tokenPromise = loadMultichainTokenTransfers(walletAddress);
    const results = await Promise.all(CHAINS.map(selected => append && !cursors?.[selected.id] ? Promise.resolve({ chainId: selected.id, items: [], cursor: undefined, error: "", skipped: true }) : fetchChainTransactions(selected, walletAddress, cursors?.[selected.id] || null)));
    const additions = results.flatMap(result => result.items);
    setFeedTransactions(current => {
      const combined = append ? [...current, ...additions] : additions;
      const unique = new Map();
      combined.forEach(tx => unique.set(tx.chainId + ":" + tx.hash, tx));
      return [...unique.values()].sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
    });
    setFeedCursors(current => {
      const next = { ...(append ? current : {}) };
      results.forEach(result => { if (result.skipped) return; if (result.cursor) next[result.chainId] = result.cursor; else delete next[result.chainId]; });
      return next;
    });
    setFeedErrors(Object.fromEntries(results.filter(result => result.error).map(result => [result.chainId, result.error])));
    setFeedLoading(false);
    await tokenPromise;
  }

  function loadMoreMultichain() {
    if (Object.keys(feedCursors).length && !feedLoading) loadMultichainHistory(address.trim(), feedCursors, true);
  }
  const visibleTokenTransfers = tokenTransfers.filter(item => {
    const raw = item.total?.value ?? item.total?.amount ?? item.amount ?? "0";
    const value = String(raw).trim();
    try {
      if (value.includes(".")) return Number.isFinite(Number(value)) && Number(value) > 0;
      return BigInt(value) > 0n;
    } catch { return true; }
  });
  const activityDateKey = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
  const datedActivity = feedTransactions.map(tx => ({ date: new Date(tx.timestamp || "") })).filter(item => Number.isFinite(item.date.getTime()));
  const activityByDay = datedActivity.reduce((counts, item) => {
    const key = activityDateKey(item.date);
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
  const activeDays = Object.keys(activityByDay).length;
  const oldestObserved = datedActivity.length ? new Date(Math.min(...datedActivity.map(item => item.date.getTime()))) : null;
  const latestObserved = datedActivity.length ? new Date(Math.max(...datedActivity.map(item => item.date.getTime()))) : null;
  const activityCalendarDays = Array.from({ length: 84 }, (_, index) => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - (83 - index));
    const key = activityDateKey(date);
    return { key, date, count: activityByDay[key] || 0 };
  });
  const chainActivityCounts = CHAINS.map(item => ({ ...item, count: feedTransactions.filter(tx => tx.chainId === item.id).length }));
  const activityMonthLabels = activityCalendarDays.filter((day, index) => index === 0 || day.date.getDate() === 1).map(day => ({ key: day.key, label: day.date.toLocaleDateString(undefined, { month: "short" }) }));
  return <section className="wallet-intel">
    <div className="wallet-intel-heading">
      <span className="section-kicker">PUBLIC ON-CHAIN DATA · NO WALLET CONNECTION REQUIRED</span>
      <h1>Wallet <span>Intelligence</span></h1>
      <p>Проверьте публичные данные EVM-адреса в сетях GM-GN.</p>
    </div>

    <form className="wallet-search" onSubmit={checkWallet}>
      <label htmlFor="wallet-address">Адрес кошелька</label>
      <div className="wallet-input-row">
        <input id="wallet-address" value={address} onChange={e => setAddress(e.target.value)} placeholder="0x…" spellCheck="false" autoComplete="off"/>
        {connectedAccount && <button type="button" className="use-connected" onClick={() => setAddress(connectedAccount)}>My wallet</button>}
      </div>
      <label htmlFor="wallet-chain">Сеть</label>
      <select id="wallet-chain" value={chainId} onChange={e => { setChainId(Number(e.target.value)); setResult(null); }}>
        {CHAINS.map(item => <option value={item.id} key={item.id}>{item.name} · {item.type}</option>)}
      </select>
      <button className="wallet-check-button" type="submit" disabled={loading}>
        {loading ? <RefreshCw size={16} className="spin"/> : <Search size={16}/>}
        {loading ? "Проверяем…" : "Check wallet"}
      </button>
    </form>

    {error && <div className="wallet-error"><AlertCircle size={17}/>{error}</div>}

    {result && <div className="wallet-result">
      <div className="wallet-result-top">
        <div><span className="section-kicker">WALLET PROFILE</span><strong>{short(address.trim())}</strong></div>
        <a href={result.chain.explorer + "/address/" + address.trim()} target="_blank" rel="noreferrer">Explorer <ExternalLink size={13}/></a>
      </div>
      <div className="wallet-metric-grid">
        <div className="wallet-metric"><Wallet size={17}/><strong>{result.balance} {result.chain.symbol}</strong><span>Native balance</span></div>
        <div className="wallet-metric"><Activity size={17}/><strong>{result.nonce.toLocaleString()}</strong><span>Account nonce (RPC)</span></div>
        <div className="wallet-metric"><Clock3 size={17}/><strong>Block {result.blockNumber.toLocaleString()}</strong><span>Latest network block at check</span></div>
        <div className="wallet-metric"><ShieldCheck size={17}/><strong>{result.accountType}</strong><span>Address type</span></div>
      </div>
      <div className="wallet-data-note">Данные получены напрямую из публичного RPC {result.chain.name}. Nonce — сетевой счётчик аккаунта из RPC. Он не равен числу всех входящих и исходящих операций; для контрактных адресов его нельзя трактовать как число обычных исходящих транзакций.</div>
      {checkedAt && <div className="wallet-checked-at">Updated {checkedAt.toLocaleString()}</div>}
    </div>}
    {result && <div className="wallet-history-tabs" role="tablist" aria-label="Wallet history">
      <button type="button" role="tab" aria-selected={historyTab === "activity"} className={historyTab === "activity" ? "active" : ""} onClick={() => setHistoryTab("activity")}>Multichain Activity <span>{feedTransactions.length}</span></button>
      <button type="button" role="tab" aria-selected={historyTab === "tokens"} className={historyTab === "tokens" ? "active" : ""} onClick={() => setHistoryTab("tokens")}>Token Transfers <span>{visibleTokenTransfers.length}</span></button>
      <button type="button" role="tab" aria-selected={historyTab === "analytics"} className={historyTab === "analytics" ? "active" : ""} onClick={() => setHistoryTab("analytics")}>Wallet Analytics</button>
    </div>}
    {result && historyTab === "activity" && <section className="wallet-history">
      <div className="wallet-history-heading"><div><span className="section-kicker">CROSS-CHAIN INDEXERS</span><h2>Multichain Activity</h2></div><span>{feedTransactions.length} loaded</span></div>
      <div className="wallet-feed-filters">
        <label>Network<select value={feedChainFilter} onChange={e => setFeedChainFilter(e.target.value)}><option value="all">All networks</option>{CHAINS.map(item => <option value={String(item.id)} key={item.id}>{item.name}</option>)}</select></label>
        <label>Direction<select value={feedDirectionFilter} onChange={e => setFeedDirectionFilter(e.target.value)}><option value="all">All activity</option><option value="in">Incoming (IN)</option><option value="out">Outgoing (OUT)</option></select></label>
      </div>
      {Object.entries(feedErrors).map(([id, message]) => <div className="wallet-api-note" key={id}><strong>{CHAINS.find(item => item.id === Number(id))?.name || "Network"}:</strong> {message}</div>)}
      {feedLoading && <div className="wallet-api-note">Loading activity across Base, LitVM and GIWA…</div>}
      {!feedLoading && feedTransactions.length === 0 && <div className="wallet-api-note">История пока не возвращена доступными индексаторами. Это не означает нулевую активность.</div>}
      <div className="wallet-tx-list">
        {feedTransactions.filter(tx => (feedChainFilter === "all" || String(tx.chainId) === feedChainFilter) && (feedDirectionFilter === "all" || (feedDirectionFilter === "in" ? tx.incoming : tx.outgoing))).map(tx => {
          const valueWei = BigInt(tx.value || "0");
          const value = Number(formatEther(valueWei));
          const direction = tx.incoming ? "IN" : tx.outgoing ? "OUT" : "RELATED";
          const valueLabel = valueWei === 0n && tx.to?.hash ? "Contract call · no native transfer" : value.toLocaleString(undefined,{maximumFractionDigits:6}) + " " + tx.symbol;
          return <div className="wallet-tx-row" key={tx.chainId + ":" + tx.hash}>
            <span className={direction === "IN" ? "wallet-tx-direction in" : "wallet-tx-direction out"}>{direction}</span>
            <div className="wallet-tx-main"><strong>{tx.method || (tx.to?.hash ? "Transfer / contract call" : "Contract creation")}</strong><span>{tx.chainName} · {tx.timestamp ? new Date(tx.timestamp).toLocaleString() : "Time unavailable"} · {short(tx.from?.hash || "")} → {short(tx.to?.hash || "Contract creation")}</span></div>
            <div className="wallet-tx-value"><strong>{valueLabel}</strong><a href={tx.explorer + "/tx/" + tx.hash} target="_blank" rel="noreferrer">View <ExternalLink size={11}/></a></div>
          </div>;
        })}
      </div>
      {Object.keys(feedCursors).length > 0 && <button className="wallet-load-more" type="button" disabled={feedLoading} onClick={loadMoreMultichain}>{feedLoading ? "Loading…" : "Load more across networks"}</button>}
      <div className="wallet-api-note">Base history requires a secure server-side indexer/proxy. Missing history is shown as unavailable, never as zero activity.</div>
    </section>}
    {result && historyTab === "tokens" && <section className="wallet-history token-history">
      <div className="wallet-history-heading"><div><span className="section-kicker">ERC-20 INDEXERS</span><h2>Token Transfers</h2></div><span>{visibleTokenTransfers.length} transfers</span></div>
      {tokenLoading && <div className="wallet-api-note">Loading token transfers across supported networks…</div>}
      {Object.entries(tokenErrors).map(([id, message]) => <div className="wallet-api-note" key={id}><strong>{CHAINS.find(item => item.id === Number(id))?.name || "Network"}:</strong> {message}</div>)}
      {!tokenLoading && tokenTransfers.length === 0 && <div className="wallet-api-note">Token transfer history is not available from one or more explorers yet. An empty result is not proof that the wallet holds no tokens.</div>}
      <div className="wallet-tx-list">
        {visibleTokenTransfers.map(item => {
          const raw = item.total?.value ?? item.total?.amount ?? item.amount ?? "0";
          const decimals = Number(item.total?.decimals ?? item.token?.decimals ?? 18);
          let tokenAmount = "0";
          try { tokenAmount = formatUnits(BigInt(raw), Number.isFinite(decimals) ? decimals : 18); } catch { tokenAmount = String(raw); }
          const symbol = item.token?.symbol || item.token?.name || "Unknown token";
          const txHash = item.transaction_hash || item.tx_hash;
          const tokenAddress = item.token?.address?.hash || item.token?.address || "";
          const direction = item.incoming ? "IN" : item.outgoing ? "OUT" : "RELATED";
          const fromAddress = item.from?.hash || "";
          const toAddress = item.to?.hash || "";
          return <div className="wallet-tx-row" key={item.chainId + ":" + txHash + ":" + (item.log_index ?? item.index ?? "") + ":" + tokenAddress}>
            <span className={direction === "IN" ? "wallet-tx-direction in" : "wallet-tx-direction out"}>{direction}</span>
            <div className="wallet-tx-main">
              <strong>{symbol}</strong>
              <span>{item.chainName} · {item.timestamp ? new Date(item.timestamp).toLocaleString() : "Time unavailable"}</span>
              <span className="wallet-tx-details">
                From: {fromAddress ? <a href={item.explorer + "/address/" + fromAddress} target="_blank" rel="noreferrer">{short(fromAddress)}</a> : "Unknown"}
                {" · "}
                To: {toAddress ? <a href={item.explorer + "/address/" + toAddress} target="_blank" rel="noreferrer">{short(toAddress)}</a> : "Unknown"}
              </span>
              <span className="wallet-tx-details wallet-token-contract">
                Token contract: {tokenAddress ? <a href={item.explorer + "/address/" + tokenAddress} target="_blank" rel="noreferrer">{short(tokenAddress)} <ExternalLink size={10}/></a> : "Unavailable"}
                {item.log_index != null && <> · Log #{item.log_index}</>}
              </span>
            </div>
            <div className="wallet-tx-value"><strong>{Number(tokenAmount).toLocaleString(undefined,{maximumFractionDigits:8})} {symbol}</strong><a href={item.explorer + "/tx/" + txHash} target="_blank" rel="noreferrer">View transaction <ExternalLink size={11}/></a></div>
          </div>;
        })}
      </div>
      {Object.keys(tokenCursors).length > 0 && <button className="wallet-load-more" type="button" disabled={tokenLoading} onClick={loadMoreTokenTransfers}>{tokenLoading ? "Loading…" : "Load more token transfers"}</button>}
      <div className="wallet-api-note">Token transfers are explorer-indexed ERC-20 events. Zero-value Transfer events are hidden from this list to avoid presenting them as meaningful token movements. Native coin transfers and internal contract movements are tracked separately.</div>
    </section>}
    {result && historyTab === "analytics" && <section className="wallet-analytics">
      <div className="wallet-analytics-heading"><div><span className="section-kicker">ON-CHAIN OVERVIEW</span><h2>Wallet Analytics</h2></div><span>{feedLoading ? "Updating…" : "Loaded data"}</span></div>
      <div className="wallet-analytics-metrics">
        <div><strong>{feedTransactions.length.toLocaleString()}</strong><span>Transactions loaded</span></div>
        <div><strong>{activeDays.toLocaleString()}</strong><span>Active days observed</span></div>
        <div><strong>{oldestObserved ? oldestObserved.toLocaleDateString() : "—"}</strong><span>First observed</span></div>
        <div><strong>{latestObserved ? latestObserved.toLocaleDateString() : "—"}</strong><span>Last activity</span></div>
      </div>
      <div className="wallet-analytics-subheading"><strong>Activity by network</strong><span>Loaded transactions</span></div>
      <div className="wallet-network-breakdown">
        {chainActivityCounts.map(item => <div key={item.id}><i style={{ background: item.color }}/><span>{item.name}</span><strong>{item.count.toLocaleString()}</strong></div>)}
      </div>
      <div className="wallet-analytics-subheading"><strong>Activity calendar</strong><span>Last 12 weeks · local time</span></div>
      {feedTransactions.length === 0
        ? <div className="wallet-api-note">Календарь появится, когда индексатор вернёт историю транзакций.</div>
        : <div className="wallet-calendar-wrap">
            <div className="wallet-calendar-months">{activityMonthLabels.map(month => <span key={month.key}>{month.label}</span>)}</div>
            <div className="wallet-calendar">{activityCalendarDays.map(day => <span key={day.key} className={"wallet-calendar-day" + (day.count ? " level-" + Math.min(day.count, 4) : "")} title={day.key + ": " + day.count + " transactions"} aria-label={day.key + ": " + day.count + " transactions"}/>)}</div>
            <div className="wallet-calendar-legend"><span>Less</span>{[0,1,2,3,4].map(level => <i key={level} className={level ? "level-" + level : ""}/>)}<span>More</span></div>
          </div>}
      <p className="wallet-analytics-note">Статистика рассчитана по {feedTransactions.length.toLocaleString()} загруженным multichain-записям. First observed — самая ранняя дата среди загруженных транзакций, а не гарантированная дата создания кошелька. Нажмите Load more в Multichain Activity, чтобы расширить период.</p>
    </section>}
    <div className="wallet-intel-footnote">Проверка адреса не требует подключения кошелька и не запрашивает подпись или транзакцию. Base — mainnet; LitVM и GIWA — testnet.</div>
  </section>;
}
