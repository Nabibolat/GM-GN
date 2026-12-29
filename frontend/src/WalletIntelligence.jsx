import { useEffect, useState } from "react";
import { JsonRpcProvider, formatEther, formatUnits, isAddress, id } from "ethers";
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
  const [chainId, setChainId] = useState(4441);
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
  const [fullHistoryLoading, setFullHistoryLoading] = useState(false);
  const [fullHistoryProgress, setFullHistoryProgress] = useState(0);
  const [feedChainFilter, setFeedChainFilter] = useState("all");
  const [feedDirectionFilter, setFeedDirectionFilter] = useState("all");
  const [tokenTransfers, setTokenTransfers] = useState([]);
  const [tokenCursors, setTokenCursors] = useState({});
  const [tokenErrors, setTokenErrors] = useState({});
  const [tokenLoading, setTokenLoading] = useState(false);
  const [tokenBalances, setTokenBalances] = useState([]);
  const [tokenBalancesLoading, setTokenBalancesLoading] = useState(false);
  const [tokenBalancesError, setTokenBalancesError] = useState("");
  const [historyTab, setHistoryTab] = useState("activity");
  const [defiPositions, setDefiPositions] = useState([]);
  const [defiScanStatus, setDefiScanStatus] = useState("idle");
  const [defiScanProgress, setDefiScanProgress] = useState({ done: 0, total: 0 });
  const [defiScanError, setDefiScanError] = useState("");
  const [defiNftDiscovery, setDefiNftDiscovery] = useState({ status: "idle", count: 0, error: "" });
  const chain = CHAINS.find(item => item.id === chainId);
  const [developerReport, setDeveloperReport] = useState(null);
  const [developerLoading, setDeveloperLoading] = useState(false);
  const [developerError, setDeveloperError] = useState("");
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => { if (connectedAccount) setAddress(connectedAccount); }, [connectedAccount]);

  async function loadDeveloperReport() {
    const base = import.meta.env.VITE_DEVELOPER_API_URL;
    if (!base) {
      setDeveloperError("Developer API ещё не подключён. Разверните Worker по инструкции worker/README.md и задайте VITE_DEVELOPER_API_URL при сборке сайта.");
      setDeveloperReport(null);
      return;
    }
    if (!isAddress(address.trim())) {
      setDeveloperError("Введите корректный EVM-адрес.");
      return;
    }
    setDeveloperLoading(true);
    setDeveloperError("");
    setDeveloperReport(null);
    try {
      const apiBase = base.endsWith("/") ? base.slice(0, -1) : base;
      const response = await fetch(apiBase + "/api/developer/" + chainId + "/" + address.trim());
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Developer API request failed");
      setDeveloperReport(payload);
    } catch (e) {
      setDeveloperError(e?.message || "Не удалось загрузить Developer Reputation.");
    } finally {
      setDeveloperLoading(false);
    }
  }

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
    setTokenBalances([]);
    setTokenBalancesError("");
    setDefiPositions([]);
    setDefiScanStatus("idle");
    setDefiScanProgress({ done: 0, total: 0 });
    setDefiScanError("");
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
      await Promise.all([
        loadMultichainHistory(address.trim()),
        loadTokenBalances(selected, address.trim())
      ]);
      await Promise.all([
        loadFullLitVMHistory(),
        loadFullTokenTransferHistory()
      ]);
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

  async function loadTokenBalances(selected, walletAddress) {
    setTokenBalancesLoading(true);
    setTokenBalancesError("");
    if (!selected.historyApiBase) {
      setTokenBalances([]);
      setTokenBalancesError(selected.historyNote || "Token balance API is not configured for this network.");
      setTokenBalancesLoading(false);
      return;
    }
    try {
      const response = await fetch(selected.historyApiBase + "/addresses/" + walletAddress + "/token-balances", { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("Token balance API returned HTTP " + response.status);
      const payload = await response.json();
      if (!Array.isArray(payload)) throw new Error("Unexpected token balance API response.");
      setTokenBalances(payload.filter(item => {
        try { return BigInt(item.value || "0") !== 0n; } catch { return false; }
      }).map(item => ({ ...item, chainId: selected.id, chainName: selected.name, explorer: selected.explorer })));
    } catch (e) {
      setTokenBalances([]);
      setTokenBalancesError(e?.message || "Unable to load token balances.");
    } finally {
      setTokenBalancesLoading(false);
    }
  }

  async function loadMultichainTokenTransfers(walletAddress, cursors = null, append = false) {
    setTokenLoading(true);
    const results = await Promise.all(CHAINS.filter(selected => selected.id === chainId).map(selected => append && !cursors?.[selected.id]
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

  async function loadFullTokenTransferHistory() {
    const selected = CHAINS.find(item => item.id === chainId);
    const walletAddress = address.trim();
    if (!selected?.historyApiBase || !walletAddress) return;
    setTokenLoading(true);
    setTokenErrors({});
    const allItems = new Map();
    const seenCursors = new Set();
    let cursor = null;
    let pages = 0;
    try {
      do {
        const page = await fetchChainTokenTransfers(selected, walletAddress, cursor);
        if (page.error) {
          setTokenErrors({ [selected.id]: page.error });
          break;
        }
        page.items.forEach(item => {
          const key = item.chainId + ":" + (item.transaction_hash || item.tx_hash || item.hash || "") + ":" + (item.log_index ?? item.index ?? "") + ":" + (item.token?.address?.hash || item.token?.address || "");
          allItems.set(key, item);
        });
        cursor = page.cursor;
        pages += 1;
        if (cursor) {
          const cursorKey = JSON.stringify(cursor);
          if (seenCursors.has(cursorKey)) {
            setTokenErrors({ [selected.id]: "Explorer повторил cursor. Загрузка остановлена, чтобы избежать зацикливания." });
            break;
          }
          seenCursors.add(cursorKey);
        }
        if (!page.items.length && cursor) {
          setTokenErrors({ [selected.id]: "Explorer вернул пустую страницу с продолжением. Загрузка остановлена." });
          break;
        }
      } while (cursor && pages < 500);
      if (pages >= 500 && cursor) setTokenErrors({ [selected.id]: "Достигнут защитный предел в 500 страниц. История загружена не полностью." });
      setTokenTransfers([...allItems.values()].sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()));
      setTokenCursors(cursor ? { [selected.id]: cursor } : {});
    } finally {
      setTokenLoading(false);
    }
  }

  async function loadMultichainHistory(walletAddress, cursors = null, append = false) {
    setFeedLoading(true);
    const results = await Promise.all(CHAINS.filter(selected => selected.id === chainId).map(selected => append && !cursors?.[selected.id] ? Promise.resolve({ chainId: selected.id, items: [], cursor: undefined, error: "", skipped: true }) : fetchChainTransactions(selected, walletAddress, cursors?.[selected.id] || null)));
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
    setFeedErrors(current => ({ ...(append ? current : {}), ...Object.fromEntries(results.filter(result => result.error).map(result => [result.chainId, result.error])) }));
    setFeedLoading(false);
  }

  function loadMoreMultichain() {
    if (Object.keys(feedCursors).length && !feedLoading) loadMultichainHistory(address.trim(), feedCursors, true);
  }

  async function loadFullLitVMHistory() {
    const selected = CHAINS.find(item => item.id === chainId);
    if (!selected || !address.trim() || feedLoading || fullHistoryLoading) return;
    setFullHistoryLoading(true);
    setFeedLoading(true);
    setFullHistoryProgress(0);
    let cursor = feedCursors[selected.id] || null;
    let loaded = 0;
    try {
      if (!cursor) {
        const firstPage = await fetchChainTransactions(selected, address.trim());
        loaded += firstPage.items.length;
        setFeedTransactions(current => {
          const unique = new Map(current.map(tx => [tx.chainId + ":" + tx.hash, tx]));
          firstPage.items.forEach(tx => unique.set(tx.chainId + ":" + tx.hash, tx));
          return [...unique.values()].sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
        });
        cursor = firstPage.cursor;
        if (firstPage.error) {
          setFeedErrors(current => ({ ...current, [selected.id]: firstPage.error }));
          return;
        }
      }
      while (cursor) {
        const page = await fetchChainTransactions(selected, address.trim(), cursor);
        loaded += page.items.length;
        setFeedTransactions(current => {
          const unique = new Map(current.map(tx => [tx.chainId + ":" + tx.hash, tx]));
          page.items.forEach(tx => unique.set(tx.chainId + ":" + tx.hash, tx));
          return [...unique.values()].sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
        });
        if (page.error) {
          setFeedErrors(current => ({ ...current, [selected.id]: page.error }));
          break;
        }
        cursor = page.cursor;
        setFeedCursors(current => {
          const next = { ...current };
          if (cursor) next[selected.id] = cursor;
          else delete next[selected.id];
          return next;
        });
        setFullHistoryProgress(loaded);
        if (!page.items.length && cursor) {
          setFeedErrors(current => ({ ...current, [selected.id]: "API вернул пустую страницу с продолжением. Загрузка остановлена, чтобы избежать зацикливания." }));
          break;
        }
      }
      if (!cursor) setFeedErrors(current => { const next = { ...current }; delete next[selected.id]; return next; });
    } finally {
      setFeedLoading(false);
      setFullHistoryLoading(false);
    }
  }

  const visibleTokenTransfers = tokenTransfers.filter(item => {
    const raw = item.total?.value ?? item.total?.amount ?? item.amount ?? "0";
    const value = String(raw).trim();
    try {
      if (value.includes(".")) return Number.isFinite(Number(value)) && Number(value) > 0;
      return BigInt(value) > 0n;
    } catch { return true; }
  });
  const tokenAnalytics = (() => {
    const grouped = new Map();
    visibleTokenTransfers.forEach(item => {
      const tokenAddress = item.token?.address?.hash || item.token?.address || "";
      const key = item.chainId + ":" + tokenAddress.toLowerCase();
      const raw = item.total?.value ?? item.total?.amount ?? item.amount ?? "0";
      const decimalsValue = Number(item.total?.decimals ?? item.token?.decimals ?? 18);
      const decimals = Number.isFinite(decimalsValue) && decimalsValue >= 0 ? decimalsValue : 18;
      let rawAmount = 0n;
      try { rawAmount = BigInt(raw); } catch { return; }
      if (!grouped.has(key)) grouped.set(key, {
        address: tokenAddress,
        symbol: item.token?.symbol || item.token?.name || "Unknown token",
        name: item.token?.name || item.token?.symbol || "Unknown token",
        decimals,
        transfers: 0,
        incoming: 0,
        outgoing: 0,
        totalRaw: 0n,
        lastActivity: item.timestamp || null,
        explorer: item.explorer
      });
      const token = grouped.get(key);
      token.transfers += 1;
      if (item.incoming) token.incoming += 1;
      if (item.outgoing) token.outgoing += 1;
      if (decimals === token.decimals) token.totalRaw += rawAmount;
      if (!token.lastActivity || new Date(item.timestamp || 0) > new Date(token.lastActivity)) token.lastActivity = item.timestamp || token.lastActivity;
    });
    return [...grouped.values()].sort((a, b) => b.transfers - a.transfers);
  })();
  const activityDateKey = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");

  const analyticsTransactions = feedTransactions.filter(tx => tx.chainId === chainId);
  const walletLower = address.trim().toLowerCase();
  const deployedContracts = (() => {
    const contracts = new Map();
    analyticsTransactions.forEach(tx => {
      const creator = tx.from?.hash?.toLowerCase();
      const contractAddress = tx.created_contract?.hash;
      // Only count explicit top-level contract creations.
      if (creator !== walletLower || tx.to?.hash || !contractAddress) return;
      const key = contractAddress.toLowerCase();
      if (!contracts.has(key)) contracts.set(key, {
        address: contractAddress,
        name: tx.created_contract?.name || tx.created_contract?.metadata?.name || "Smart contract",
        deployedAt: tx.timestamp || null,
        deploymentHash: tx.hash,
        interactions: 0,
        lastInteraction: tx.timestamp || null
      });
    });
    analyticsTransactions.forEach(tx => {
      const target = tx.to?.hash?.toLowerCase();
      const creator = tx.from?.hash?.toLowerCase();
      if (!target || creator !== walletLower || !contracts.has(target)) return;
      const contract = contracts.get(target);
      contract.interactions += 1;
      if (!contract.lastInteraction || new Date(tx.timestamp || 0) > new Date(contract.lastInteraction)) contract.lastInteraction = tx.timestamp || contract.lastInteraction;
    });
    return [...contracts.values()].sort((a, b) => new Date(b.deployedAt || 0) - new Date(a.deployedAt || 0));
  })();
  const contractsHistoryComplete = Boolean(result && !feedCursors[chainId] && !feedErrors[chainId]);

  const tokenContractSet = new Set([
    ...tokenBalances.map(item => item.token?.address?.hash || item.token?.address || item.token?.address_hash || ""),
    ...tokenTransfers.map(item => item.token?.address?.hash || item.token?.address || item.token?.address_hash || "")
  ].map(value => String(value).toLowerCase()).filter(Boolean));
  const protocolNamePattern = /\b(uniswap|sushiswap|pancakeswap|curve finance|balancer|1inch|odos|kyber|aave|compound|makerdao|spark protocol|lido|rocket pool|rocketpool|eigenlayer|etherfi|pendle|yearn|beefy|morpho|venus|gmx|gains network|velodrome|aerodrome|trader joe|orca|jupiter)\b/i;
  const defiInteractions = analyticsTransactions.flatMap(tx => {
    const target = tx.to || {};
    const targetAddress = String(target.hash || "").toLowerCase();
    if (!tx.outgoing || !targetAddress || tokenContractSet.has(targetAddress)) return [];
    const tags = Array.isArray(target.public_tags) ? target.public_tags : [];
    const tagText = tags.map(tag => [tag?.display_name, tag?.label, tag?.name, tag?.tag].filter(Boolean).join(" ")).join(" ");
    const protocolName = target.name || target.metadata?.name || target.ens_domain_name || "";
    const method = tx.method || tx.decoded_input?.method_call || tx.decoded_input?.method_name || "";
    const identity = [protocolName, tagText].filter(Boolean).join(" ");
    const isKnownProtocol = protocolNamePattern.test(identity);
    if (!isKnownProtocol) return [];
    const dexAction = /\b(swap|exactinput|exactoutput|addliquidity|removeliquidity)\b/i.test(String(method)) || /\b(uniswap|sushiswap|pancakeswap|curve finance|balancer|1inch|odos|kyber|velodrome|aerodrome|trader joe)\b/i.test(identity);
    const positionAction = /\b(stake|unstake|deposit|withdraw|borrow|repay|supply|redeem)\b/i.test(String(method));
    return [{
      hash: tx.hash,
      timestamp: tx.timestamp || null,
      address: target.hash,
      protocolName: protocolName || tags[0]?.display_name || tags[0]?.label || "Recognized DeFi interaction",
      recognized: isKnownProtocol,
      method: method || "Protocol contract call (method not decoded)",
      category: dexAction ? "DEX" : positionAction ? "Position" : "Protocol",
      positionAction,
      explorer: tx.explorer,
      chainName: tx.chainName
    }];
  });
  const defiProtocols = (() => {
    const grouped = new Map();
    defiInteractions.forEach(item => {
      const key = item.address.toLowerCase();
      if (!grouped.has(key)) grouped.set(key, {
        address: item.address,
        name: item.protocolName,
        recognized: item.recognized,
        calls: 0,
        dexCalls: 0,
        positionCalls: 0,
        lastActivity: item.timestamp,
        explorer: item.explorer
      });
      const protocol = grouped.get(key);
      protocol.calls += 1;
      if (item.category === "DEX") protocol.dexCalls += 1;
      if (item.positionAction) protocol.positionCalls += 1;
      if (!protocol.lastActivity || new Date(item.timestamp || 0) > new Date(protocol.lastActivity)) protocol.lastActivity = item.timestamp;
    });
    return [...grouped.values()].sort((a, b) => b.calls - a.calls);
  })();
  const recognizedDefiProtocols = defiProtocols.filter(item => item.recognized).length;
  const dexInteractionCount = defiInteractions.filter(item => item.category === "DEX").length;
  const possiblePositionActions = defiInteractions.filter(item => item.positionAction);



  async function scanDeFiPositions() {
    if (defiScanStatus === "scanning") return;
    if (!chain?.rpc || !isAddress(address.trim())) return;
    setDefiScanStatus("scanning");
    setDefiScanError("");
    setDefiNftDiscovery({ status: "loading", count: 0, error: "" });
    setDefiPositions([]);
    const provider = new JsonRpcProvider(chain.rpc, chain.id, { staticNetwork: true });
    const wallet = address.trim();
    const eventTopics = new Set([
      id("Mint(address,uint256,uint256)").toLowerCase(),
      id("Burn(address,uint256,uint256,address)").toLowerCase(),
      id("Swap(address,uint256,uint256,uint256,uint256,address)").toLowerCase()
    ]);
    const candidatePairs = new Set();
    const v3NftCandidates = new Map();
    const stakingMethodPattern = /\b(stake|unstake|deposit|withdraw|farm|harvest|supply|redeem|lock|unlock|delegate|undelegate)\b/i;
    const stakingCandidates = new Set(analyticsTransactions
      .filter(tx => tx.outgoing && tx.to?.hash && !tokenContractSet.has(String(tx.to.hash).toLowerCase())
        && stakingMethodPattern.test(String(tx.method || tx.decoded_input?.method_call || tx.decoded_input?.method_name || "")))
      .map(tx => String(tx.to.hash).toLowerCase()));
    const walletTopic = "0x" + wallet.slice(2).toLowerCase().padStart(64, "0");
    const transferTopic = id("Transfer(address,address,uint256)").toLowerCase();
    // Scan inbound and outbound activity: NFTs can be transferred into the wallet.
    const outgoing = analyticsTransactions.filter(tx => tx.hash);
    let cursor = 0;
    let done = 0;
    const worker = async () => {
      while (cursor < outgoing.length) {
        const tx = outgoing[cursor++];
        try {
          const receipt = await provider.getTransactionReceipt(tx.hash);
          (receipt?.logs || []).forEach(log => {
            const topic0 = log.topics?.[0]?.toLowerCase();
            if (topic0 && eventTopics.has(topic0)) candidatePairs.add(log.address.toLowerCase());
            if (topic0 === transferTopic && log.topics?.length >= 4 && log.topics[2]?.toLowerCase() === walletTopic) {
              const tokenId = BigInt(log.topics[3]).toString();
              v3NftCandidates.set(log.address.toLowerCase() + ":" + tokenId, { manager: log.address.toLowerCase(), tokenId });
            }
          });
        } catch {}
        done += 1;
        if (done % 20 === 0 || done === outgoing.length) setDefiScanProgress({ done, total: outgoing.length });
      }
    };
    try {
      setDefiScanProgress({ done: 0, total: outgoing.length });
      await Promise.all(Array.from({ length: Math.min(6, outgoing.length) }, worker));
      // Discover NFTs currently owned by the wallet directly from the explorer index.
      // This is independent of loaded transaction history, so old positions are not missed.
      let nftDiscoveryError = "";
      let nftDiscoveryCount = 0;
      if (chain.historyApiBase) {
        try {
          let nextParams = null;
          let page = 0;
          const seenPages = new Set();
          while (page < 100) {
            const url = new URL(chain.historyApiBase + "/addresses/" + wallet + "/nft");
            url.searchParams.set("type", "ERC-721");
            url.searchParams.set("items_count", "100");
            if (nextParams) Object.entries(nextParams).forEach(([key, value]) => url.searchParams.set(key, String(value)));
            const pageKey = url.toString();
            if (seenPages.has(pageKey)) break;
            seenPages.add(pageKey);
            const response = await fetch(pageKey, { headers: { Accept: "application/json" } });
            if (!response.ok) throw new Error("NFT index returned HTTP " + response.status);
            const payload = await response.json();
            const items = Array.isArray(payload.items) ? payload.items : [];
            items.forEach(item => {
              const manager = item.token?.address_hash || item.token?.address?.hash || item.token_contract_address_hash;
              const tokenId = item.id ?? item.token_id;
              if (manager && tokenId != null && item.token_type !== "ERC-20") {
                v3NftCandidates.set(manager.toLowerCase() + ":" + String(tokenId), { manager: manager.toLowerCase(), tokenId: String(tokenId) });
                nftDiscoveryCount += 1;
              }
            });
            nextParams = payload.next_page_params || null;
            page += 1;
            if (!nextParams || !items.length) break;
          }
          setDefiNftDiscovery({ status: "loaded", count: nftDiscoveryCount, error: "" });
        } catch (e) {
          nftDiscoveryError = e?.message || "NFT index unavailable";
          setDefiNftDiscovery({ status: "unavailable", count: nftDiscoveryCount, error: nftDiscoveryError });
        }
      } else {
        nftDiscoveryError = "Для этой сети не настроен NFT explorer API.";
        setDefiNftDiscovery({ status: "unavailable", count: 0, error: nftDiscoveryError });
      }
      const call = (to, data) => provider.call({ to, data });
      const word = (hex, index = 0) => BigInt("0x" + hex.replace(/^0x/, "").slice(index * 64, (index + 1) * 64));
      const addressWord = (hex) => "0x" + hex.replace(/^0x/, "").slice(-40);
      const balanceData = "0x70a08231" + wallet.slice(2).toLowerCase().padStart(64, "0");
      const tokenMeta = new Map();
      tokenBalances.forEach(item => {
        const token = item.token || {};
        const tokenAddress = token.address?.hash || token.address || token.address_hash || "";
        if (tokenAddress) tokenMeta.set(tokenAddress.toLowerCase(), {
          symbol: token.symbol || token.name || "Unknown",
          name: token.name || token.symbol || "Unknown token",
          decimals: Number(token.decimals ?? 18),
          price: Number(token.exchange_rate)
        });
      });
      const positions = [];
      const failed = [];
      let pairIndex = 0;
      for (const pairAddress of candidatePairs) {
        pairIndex += 1;
        try {
          const [balanceHex, token0Hex, token1Hex, reservesHex, supplyHex] = await Promise.all([
            call(pairAddress, balanceData),
            call(pairAddress, "0x0dfe1681"),
            call(pairAddress, "0xd21220a7"),
            call(pairAddress, "0x0902f1ac"),
            call(pairAddress, "0x18160ddd")
          ]);
          const lpBalance = BigInt(balanceHex);
          const totalSupply = BigInt(supplyHex);
          if (lpBalance === 0n || totalSupply === 0n) continue;
          const token0 = addressWord(token0Hex).toLowerCase();
          const token1 = addressWord(token1Hex).toLowerCase();
          const reserve0 = word(reservesHex, 0);
          const reserve1 = word(reservesHex, 1);
          const [dec0Hex, dec1Hex] = await Promise.all([call(token0, "0x313ce567"), call(token1, "0x313ce567")]);
          const decimals0 = Number(word(dec0Hex));
          const decimals1 = Number(word(dec1Hex));
          if (decimals0 > 36 || decimals1 > 36) throw new Error("Invalid token decimals");
          const amount0 = Number(formatUnits(reserve0 * lpBalance / totalSupply, decimals0));
          const amount1 = Number(formatUnits(reserve1 * lpBalance / totalSupply, decimals1));
          const meta0 = tokenMeta.get(token0);
          const meta1 = tokenMeta.get(token1);
          const readExplorerTokenPrice = async tokenAddress => {
            if (!chain.historyApiBase) return null;
            try {
              const response = await fetch(chain.historyApiBase + "/tokens/" + tokenAddress, { headers: { Accept: "application/json" } });
              if (!response.ok) return null;
              const tokenInfo = await response.json();
              const price = Number(tokenInfo.exchange_rate);
              return Number.isFinite(price) && price > 0 ? price : null;
            } catch { return null; }
          };
          const [explorerPrice0, explorerPrice1] = await Promise.all([
            meta0?.price > 0 ? Promise.resolve(meta0.price) : readExplorerTokenPrice(token0),
            meta1?.price > 0 ? Promise.resolve(meta1.price) : readExplorerTokenPrice(token1)
          ]);
          const price0 = explorerPrice0;
          const price1 = explorerPrice1;
          const usdValue = price0 != null && price1 != null ? amount0 * price0 + amount1 * price1 : null;
          positions.push({
            address: pairAddress,
            protocol: "Unverified V2-style AMM pool",
            type: "LP position",
            token0: meta0?.symbol || short(token0),
            token1: meta1?.symbol || short(token1),
            amount0,
            amount1,
            usdValue,
            balance: formatUnits(lpBalance, 18),
            status: "verified",
            explorer: chain.explorer
          });
        } catch (e) {
          failed.push({ address: pairAddress, error: e?.shortMessage || e?.message || "Pool state unavailable" });
        }
        setDefiScanProgress({ done: outgoing.length + pairIndex, total: outgoing.length + candidatePairs.size });
      }
      // Verify V3-compatible position NFTs against current on-chain ownership and position state.
      const nftPositions = [];
      const nftFailures = [];
      for (const candidate of v3NftCandidates.values()) {
        try {
          const tokenIdArg = BigInt(candidate.tokenId).toString(16).padStart(64, "0");
          const [ownerHex, positionHex] = await Promise.all([
            call(candidate.manager, id("ownerOf(uint256)").slice(0, 10) + tokenIdArg),
            call(candidate.manager, id("positions(uint256)").slice(0, 10) + tokenIdArg)
          ]);
          if (addressWord(ownerHex).toLowerCase() !== wallet.toLowerCase()) continue;
          const data = positionHex.replace(/^0x/, "");
          const readWord = index => BigInt("0x" + data.slice(index * 64, (index + 1) * 64));
          const token0 = "0x" + data.slice(2 * 64 + 24, 3 * 64);
          const token1 = "0x" + data.slice(3 * 64 + 24, 4 * 64);
          const fee = Number(readWord(4));
          const tickLower = Number(BigInt.asIntN(24, readWord(5)));
          const tickUpper = Number(BigInt.asIntN(24, readWord(6)));
          const liquidity = readWord(7);
          const [dec0Hex, dec1Hex, factoryHex] = await Promise.all([
            call(token0, "0x313ce567"), call(token1, "0x313ce567"),
            call(candidate.manager, id("factory()").slice(0, 10))
          ]);
          const decimals0 = Number(word(dec0Hex));
          const decimals1 = Number(word(dec1Hex));
          if (decimals0 > 36 || decimals1 > 36) throw new Error("Invalid token decimals");
          const meta0 = tokenMeta.get(token0.toLowerCase());
          const meta1 = tokenMeta.get(token1.toLowerCase());
          let amount0 = null;
          let amount1 = null;
          let usdValue = null;
          let poolAddress = null;
          let amountDetail = "NFT ownership and position parameters verified; matching pool state could not be read, so token quantities are not estimated.";
          try {
            const factory = addressWord(factoryHex);
            const poolData = id("getPool(address,address,uint24)").slice(0, 10)
              + token0.slice(2).toLowerCase().padStart(64, "0")
              + token1.slice(2).toLowerCase().padStart(64, "0")
              + fee.toString(16).padStart(64, "0");
            poolAddress = addressWord(await call(factory, poolData));
            if (poolAddress === "0x0000000000000000000000000000000000000000") throw new Error("Factory has no pool for this token pair and fee tier");
            const slot0Hex = await call(poolAddress, "0x3850c7bd");
            const sqrtCurrent = word(slot0Hex, 0);
            const sqrtRatioAtTick = tick => {
              const absTick = Math.abs(tick);
              if (absTick > 887272) throw new Error("Tick outside V3 bounds");
              const factors = [
                0xfffcb933bd6fad37aa2d162d1a594001n, 0xfff97272373d413259a46990580e213an,
                0xfff2e50f5f656932ef12357cf3c7fdccn, 0xffe5caca7e10e4e61c3624eaa0941cd0n,
                0xffcb9843d60f6159c9db58835c926644n, 0xff973b41fa98c081472e6896dfb254c0n,
                0xff2ea16466c96a3843ec78b326b52861n, 0xfe5dee046a99a2a811c461f1969c3053n,
                0xfcbe86c7900a88aedcffc83b479aa3a4n, 0xf987a7253ac413176f2b074cf7815e54n,
                0xf3392b0822b70005940c7a398e4b70f3n, 0xe7159475a2c29b7443b29c7fa6e889d9n,
                0xd097f3bdfd2022b8845ad8f792aa5825n, 0xa9f746462d870fdf8a65dc1f90e061e5n,
                0x70d869a156d2a1b890bb3df62baf32f7n, 0x31be135f97d08fd981231505542fcfa6n,
                0x9aa508b5b7a84e1c677de54f3e99bc9n, 0x5d6af8dedb81196699c329225ee604n,
                0x2216e584f5fa1ea926041bedfe98n, 0x48a170391f7dc42444e8fa2n
              ];
              let ratio = (absTick & 1) ? factors[0] : (1n << 128n);
              for (let bit = 1; bit < factors.length; bit += 1) {
                if (absTick & (1 << bit)) ratio = (ratio * factors[bit]) >> 128n;
              }
              if (tick > 0) ratio = ((1n << 256n) - 1n) / ratio;
              const remainder = ratio & ((1n << 32n) - 1n);
              return (ratio >> 32n) + (remainder === 0n ? 0n : 1n);
            };
            const q96 = 1n << 96n;
            const sqrtLower = sqrtRatioAtTick(tickLower);
            const sqrtUpper = sqrtRatioAtTick(tickUpper);
            if (sqrtCurrent <= 0n || sqrtLower <= 0n || sqrtUpper <= sqrtLower) throw new Error("Invalid pool price or tick range");
            let raw0 = 0n;
            let raw1 = 0n;
            if (sqrtCurrent <= sqrtLower) {
              raw0 = liquidity * (sqrtUpper - sqrtLower) * q96 / sqrtLower / sqrtUpper;
            } else if (sqrtCurrent < sqrtUpper) {
              raw0 = liquidity * (sqrtUpper - sqrtCurrent) * q96 / sqrtCurrent / sqrtUpper;
              raw1 = liquidity * (sqrtCurrent - sqrtLower) / q96;
            } else {
              raw1 = liquidity * (sqrtUpper - sqrtLower) / q96;
            }
            amount0 = Number(formatUnits(raw0, decimals0));
            amount1 = Number(formatUnits(raw1, decimals1));
            if (!Number.isFinite(amount0) || !Number.isFinite(amount1)) throw new Error("Token amount is outside numeric range");
            const readPrice = async (tokenAddress, meta) => {
              if (Number(meta?.price) > 0) return Number(meta.price);
              if (!chain.historyApiBase) return null;
              try {
                const response = await fetch(chain.historyApiBase + "/tokens/" + tokenAddress, { headers: { Accept: "application/json" } });
                if (!response.ok) return null;
                const tokenInfo = await response.json();
                const price = Number(tokenInfo.exchange_rate);
                return Number.isFinite(price) && price > 0 ? price : null;
              } catch { return null; }
            };
            const [price0, price1] = await Promise.all([readPrice(token0, meta0), readPrice(token1, meta1)]);
            usdValue = price0 != null && price1 != null ? amount0 * price0 + amount1 * price1 : null;
            amountDetail = "Amounts calculated from the live V3 pool sqrtPriceX96, position liquidity and tick range. USD value is shown only when both token prices are supplied by the explorer.";
          } catch (poolError) {
            amountDetail = poolError?.shortMessage || poolError?.message || amountDetail;
          }
          nftPositions.push({
            address: candidate.manager, poolAddress, tokenId: candidate.tokenId,
            protocol: "Concentrated-liquidity NFT (V3-compatible)", type: "NFT LP position",
            token0: meta0?.symbol || short(token0), token1: meta1?.symbol || short(token1),
            amount0, amount1, usdValue,
            fee, tickLower, tickUpper, liquidity: liquidity.toString(),
            status: amount0 != null && amount1 != null ? "verified" : "detected",
            detail: amountDetail, explorer: chain.explorer
          });
        } catch (e) {
          nftFailures.push({ address: candidate.manager, tokenId: candidate.tokenId, protocol: "V3 NFT position candidate", type: "Position reader unavailable", status: "unreadable", error: e?.shortMessage || e?.message || "Could not read NFT position", explorer: chain.explorer });
        }
      }
      // Read common MasterChef-style staking pools and single staking-reward contracts.
      // These adapters only report balances exposed by explicit on-chain staking views.
      const stakingPositions = [];
      const stakingFailures = [];
      const readTokenMeta = async tokenAddress => {
        const cached = tokenMeta.get(tokenAddress.toLowerCase());
        if (cached) return cached;
        try {
          const [decimalsHex, symbolHex] = await Promise.all([
            call(tokenAddress, "0x313ce567"),
            call(tokenAddress, "0x95d89b41")
          ]);
          const decimals = Number(word(decimalsHex));
          const symbolData = symbolHex.replace(/^0x/, "");
          const symbol = symbolData.length >= 128
            ? (() => { const offset = Number(BigInt("0x" + symbolData.slice(0, 64))) * 2; const length = Number(BigInt("0x" + symbolData.slice(offset, offset + 64))); return new TextDecoder().decode(Uint8Array.from(symbolData.slice(offset + 64, offset + 64 + length * 2).match(/.{2}/g) || [], byte => parseInt(byte, 16))); })()
            : (() => { try { return new TextDecoder().decode(Uint8Array.from(symbolData.slice(0, 64).match(/.{2}/g) || [], byte => parseInt(byte, 16))).replace(/\0/g, "").trim(); } catch { return ""; } })();
          if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) return null;
          return { symbol: symbol || short(tokenAddress), decimals, price: null };
        } catch { return null; }
      };
      for (const stakingAddress of stakingCandidates) {
        let foundMasterChefPosition = false;
        try {
          const poolLength = Number(word(await call(stakingAddress, id("poolLength()").slice(0, 10))));
          if (Number.isInteger(poolLength) && poolLength > 0 && poolLength <= 200) {
            for (let pid = 0; pid < poolLength; pid += 1) {
              try {
                const pidArg = BigInt(pid).toString(16).padStart(64, "0");
                const walletArg = wallet.slice(2).toLowerCase().padStart(64, "0");
                const [userInfoHex, poolInfoHex] = await Promise.all([
                  call(stakingAddress, id("userInfo(uint256,address)").slice(0, 10) + pidArg + walletArg),
                  call(stakingAddress, id("poolInfo(uint256)").slice(0, 10) + pidArg)
                ]);
                const stakedRaw = word(userInfoHex, 0);
                if (stakedRaw === 0n) continue;
                const lpToken = addressWord(poolInfoHex).toLowerCase();
                if (lpToken === "0x0000000000000000000000000000000000000000") continue;
                const meta = await readTokenMeta(lpToken);
                if (!meta) continue;
                const amount = Number(formatUnits(stakedRaw, meta.decimals));
                let price = Number(meta.price) > 0 ? Number(meta.price) : null;
                if (price == null && chain.historyApiBase) {
                  try {
                    const response = await fetch(chain.historyApiBase + "/tokens/" + lpToken, { headers: { Accept: "application/json" } });
                    if (response.ok) {
                      const info = await response.json();
                      const candidatePrice = Number(info.exchange_rate);
                      if (Number.isFinite(candidatePrice) && candidatePrice > 0) price = candidatePrice;
                    }
                  } catch {}
                }
                stakingPositions.push({
                  address: stakingAddress, protocol: "MasterChef-compatible staking", type: "Staked LP balance · pool #" + pid,
                  token0: meta.symbol, token1: "—", amount0: amount, amount1: 0,
                  usdValue: price == null ? null : amount * price, status: "verified", explorer: chain.explorer
                });
                foundMasterChefPosition = true;
              } catch {}
            }
          }
        } catch {}
        if (foundMasterChefPosition) continue;
        // Synthetix-style staking rewards: stakingToken() + balanceOf(wallet).
        try {
          const stakingToken = addressWord(await call(stakingAddress, id("stakingToken()").slice(0, 10))).toLowerCase();
          if (stakingToken === "0x0000000000000000000000000000000000000000") continue;
          const stakeBalance = BigInt(await call(stakingAddress, balanceData));
          if (stakeBalance === 0n) continue;
          const [shareDecimalsHex, tokenMetaInfo] = await Promise.all([
            call(stakingAddress, "0x313ce567"),
            readTokenMeta(stakingToken)
          ]);
          const shareDecimals = Number(word(shareDecimalsHex));
          if (!tokenMetaInfo || !Number.isInteger(shareDecimals) || shareDecimals < 0 || shareDecimals > 36) continue;
          const shareAmount = Number(formatUnits(stakeBalance, shareDecimals));
          stakingPositions.push({
            address: stakingAddress, protocol: "Staking rewards contract", type: "Staking receipt balance",
            token0: tokenMetaInfo.symbol + " receipt", token1: "Underlying: " + tokenMetaInfo.symbol,
            amount0: shareAmount, amount1: null, usdValue: null, status: "detected",
            detail: "The contract exposes stakingToken() and a wallet balance. Receipt shares are verified; underlying conversion and USD value are not assumed to be 1:1.",
            explorer: chain.explorer
          });
        } catch {}
      }
      setDefiPositions([
        ...positions,
        ...failed.map(item => ({ ...item, protocol: "Pool candidate", type: "LP state unavailable", status: "unreadable", explorer: chain.explorer })),
        ...nftPositions,
        ...nftFailures,
        ...stakingPositions,
        ...stakingFailures
      ]);
      if (nftDiscoveryError && nftPositions.length === 0) {
        setDefiScanError("Индекс текущих NFT недоступен: " + nftDiscoveryError + ". Проверка по истории транзакций выполнена отдельно.");
      }
      setDefiScanStatus("complete");
    } catch (e) {
      setDefiScanError(e?.shortMessage || e?.message || "Не удалось выполнить on-chain сканирование.");
      setDefiScanStatus("error");
    } finally {
      provider.destroy();
    }
  }

  const datedActivity = analyticsTransactions.map(tx => ({ date: new Date(tx.timestamp || "") })).filter(item => Number.isFinite(item.date.getTime()));
  const activityByDay = datedActivity.reduce((counts, item) => {
    const key = activityDateKey(item.date);
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
  const activeDays = Object.keys(activityByDay).length;
  const oldestObserved = datedActivity.length ? new Date(Math.min(...datedActivity.map(item => item.date.getTime()))) : null;
  const latestObserved = datedActivity.length ? new Date(Math.max(...datedActivity.map(item => item.date.getTime()))) : null;
  const observedSpanDays = oldestObserved && latestObserved ? Math.max(1, Math.floor((new Date(latestObserved.getFullYear(), latestObserved.getMonth(), latestObserved.getDate()) - new Date(oldestObserved.getFullYear(), oldestObserved.getMonth(), oldestObserved.getDate())) / 86400000) + 1) : 0;
  const activityByWeek = datedActivity.reduce((counts, item) => {
    const date = new Date(item.date.getFullYear(), item.date.getMonth(), item.date.getDate());
    date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    const key = activityDateKey(date);
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
  const activityByMonth = datedActivity.reduce((counts, item) => {
    const key = item.date.getFullYear() + "-" + String(item.date.getMonth() + 1).padStart(2, "0");
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
  const activeWeeks = Object.keys(activityByWeek).length;
  const activeMonths = Object.keys(activityByMonth).length;
  const weeklyActivity = Array.from({ length: 12 }, (_, index) => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - ((date.getDay() + 6) % 7) - (11 - index) * 7);
    const key = activityDateKey(date);
    return { key, label: date.toLocaleDateString(undefined, { day: "numeric", month: "short" }), count: activityByWeek[key] || 0 };
  });
  const monthlyActivity = Array.from({ length: 12 }, (_, index) => {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() - (11 - index));
    const key = date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
    return { key, label: date.toLocaleDateString(undefined, { month: "short" }), count: activityByMonth[key] || 0 };
  });
  const maxWeeklyActivity = Math.max(1, ...weeklyActivity.map(item => item.count));
  const maxMonthlyActivity = Math.max(1, ...monthlyActivity.map(item => item.count));
  const calendarEnd = new Date();
  calendarEnd.setHours(0, 0, 0, 0);
  const calendarStart = new Date(calendarEnd);
  calendarStart.setDate(calendarStart.getDate() - 363 - ((calendarStart.getDay() + 6) % 7));
  const activityCalendarDays = Array.from({ length: Math.ceil((calendarEnd - calendarStart) / 86400000) + 1 }, (_, index) => {
    const date = new Date(calendarStart);
    date.setDate(date.getDate() + index);
    const key = activityDateKey(date);
    return { key, date, count: activityByDay[key] || 0 };
  });
  const activityMonthLabels = activityCalendarDays.filter(day => day.date.getDate() === 1).map(day => ({ key: day.key, label: day.date.toLocaleDateString(undefined, { month: "short" }) }));
  const maxDayActivity = Math.max(1, ...activityCalendarDays.map(day => day.count));
  const chainActivityCounts = CHAINS.map(item => {
    const chainDates = feedTransactions.filter(tx => tx.chainId === item.id).map(tx => new Date(tx.timestamp || "")).filter(date => Number.isFinite(date.getTime()));
    const oldest = chainDates.length ? new Date(Math.min(...chainDates.map(date => date.getTime()))) : null;
    const latest = chainDates.length ? new Date(Math.max(...chainDates.map(date => date.getTime()))) : null;
    const status = feedErrors[item.id] ? (item.historyApiBase ? "Error" : "Unavailable") : feedCursors[item.id] ? "More pages available" : item.historyApiBase ? "No next page reported" : "Not indexed";
    return { ...item, count: feedTransactions.filter(tx => tx.chainId === item.id).length, oldest, latest, status };
  });
  const hasPartialHistory = Boolean(feedErrors[chainId] || feedCursors[chainId]);
  const formatObservedDate = date => date ? date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";
  const hasIndexedHistory = Boolean(chain?.historyApiBase) && !feedErrors[chainId];
  return <section className="wallet-intel">
    <div className="wallet-intel-heading wallet-intel-heading-compact">
      <span className="section-kicker">ON-CHAIN PROFILE</span>
      <h1>Wallet <span>Intelligence</span></h1>
      <p>Краткая сводка активности выбранного адреса в выбранной сети.</p>
    </div>
    <form className="wallet-search wallet-search-compact" onSubmit={checkWallet}>
      <label htmlFor="wallet-address">Wallet address</label>
      <div className="wallet-input-row">
        <input id="wallet-address" value={address} onChange={e => setAddress(e.target.value)} placeholder="0x…" spellCheck="false" autoComplete="off"/>
        {connectedAccount && <button type="button" className="use-connected" onClick={() => setAddress(connectedAccount)}>My wallet</button>}
      </div>
      <label htmlFor="wallet-chain">Network</label>
      <select id="wallet-chain" value={chainId} onChange={e => { setChainId(Number(e.target.value)); setResult(null); setDeveloperReport(null); }}>
        {CHAINS.map(item => <option value={item.id} key={item.id}>{item.name} · {item.type}</option>)}
      </select>
      <button className="wallet-check-button" type="submit" disabled={loading}>{loading ? <RefreshCw size={16} className="spin"/> : <Search size={16}/>} {loading ? "Loading…" : "Show wallet info"}</button>
    </form>
    {error && <div className="wallet-error"><AlertCircle size={17}/>{error}</div>}
    {result && <section className="wallet-overview">
      <div className="wallet-overview-hero">
        <div className="wallet-overview-title"><h2>Wallet info</h2><span>Last updated: {checkedAt ? checkedAt.toLocaleString() : "—"}</span></div>
        <div className="wallet-overview-identity"><div className="wallet-chain-mark">{result.chain.name.slice(0,1)}</div><div><strong>{short(address.trim())}</strong><small>Protocol: {result.chain.name}</small></div><a href={result.chain.explorer + "/address/" + address.trim()} target="_blank" rel="noreferrer" aria-label="Open wallet in explorer"><ExternalLink size={15}/></a></div>
        <div className="wallet-overview-rank"><span>Network percentile</span><strong>—</strong><small>Not indexed yet</small></div>
      </div>
      <div className="wallet-overview-grid">
        <section className="wallet-overview-card wallet-overview-interactions"><h3>Interactions</h3><div className="wallet-overview-metrics">
          <div className="wallet-overview-metric primary"><span className="wallet-ring">TX</span><small>Transaction count</small><strong>{hasIndexedHistory ? analyticsTransactions.length.toLocaleString() : "—"}</strong></div>
          <div className="wallet-overview-metric"><span className="wallet-ring">↗</span><small>Contract interactions</small><strong>{hasIndexedHistory ? deployedContracts.reduce((sum, item) => sum + item.interactions, 0).toLocaleString() : "—"}</strong></div>
          <div className="wallet-overview-metric"><span className="wallet-ring">◇</span><small>Contracts created</small><strong>{hasIndexedHistory ? deployedContracts.length.toLocaleString() : "—"}</strong></div>
        </div></section>
        <section className="wallet-overview-card wallet-overview-finances"><h3>Finances</h3><div className="wallet-overview-metric finance-primary"><span className="wallet-ring">◈</span><small>Wallet balance</small><strong>{result.balance} {result.chain.symbol}</strong></div></section>
        <section className="wallet-overview-card wallet-overview-activity"><h3>Activity</h3><div className="wallet-overview-activity-grid">
          <div className="wallet-overview-metric activity-primary"><span className="wallet-ring">◷</span><small>Active days</small><strong>{hasIndexedHistory ? activeDays.toLocaleString() : "—"}</strong></div>
          <div className="wallet-overview-metric"><span className="wallet-ring">W</span><small>Active weeks</small><strong>{hasIndexedHistory ? activeWeeks.toLocaleString() : "—"}</strong></div>
          <div className="wallet-overview-metric"><span className="wallet-ring">M</span><small>Active months</small><strong>{hasIndexedHistory ? activeMonths.toLocaleString() : "—"}</strong></div>
          <div className="wallet-overview-dates"><div><small>Start of use</small><strong>{hasIndexedHistory ? formatObservedDate(oldestObserved) : "—"}</strong></div><div><small>Last use</small><strong>{hasIndexedHistory ? formatObservedDate(latestObserved) : "—"}</strong></div></div>
        </div></section>
      </div>
      <div className="wallet-overview-footer"><span>{feedErrors[chainId] ? "History may be incomplete" : feedCursors[chainId] ? "More transaction history is available" : "Activity is based on indexed transactions returned by the explorer"}</span><button type="button" onClick={() => setShowDetails(value => !value)}>{showDetails ? "Hide detailed data" : "Detailed data"} <span>{showDetails ? "−" : "+"}</span></button></div>
    </section>}
    {showDetails && result && <div className="wallet-history-tabs" role="tablist" aria-label="Detailed wallet data">
      <button type="button" role="tab" aria-selected={historyTab === "activity"} className={historyTab === "activity" ? "active" : ""} onClick={() => setHistoryTab("activity")}>Transactions</button>
      <button type="button" role="tab" aria-selected={historyTab === "tokens"} className={historyTab === "tokens" ? "active" : ""} onClick={() => setHistoryTab("tokens")}>Token transfers</button>
      <button type="button" role="tab" aria-selected={historyTab === "token-analytics"} className={historyTab === "token-analytics" ? "active" : ""} onClick={() => setHistoryTab("token-analytics")}>Token analytics</button>
      <button type="button" role="tab" aria-selected={historyTab === "analytics"} className={historyTab === "analytics" ? "active" : ""} onClick={() => setHistoryTab("analytics")}>Analytics</button>
      <button type="button" role="tab" aria-selected={historyTab === "contracts"} className={historyTab === "contracts" ? "active" : ""} onClick={() => setHistoryTab("contracts")}>Contracts</button>
      <button type="button" role="tab" aria-selected={historyTab === "developer"} className={historyTab === "developer" ? "active" : ""} onClick={() => { setHistoryTab("developer"); if (!developerReport && !developerLoading) loadDeveloperReport(); }}>Developer reputation</button>
      <button type="button" role="tab" aria-selected={historyTab === "defi"} className={historyTab === "defi" ? "active" : ""} onClick={() => { setHistoryTab("defi"); if (defiScanStatus === "idle") scanDeFiPositions(); }}>DeFi</button>
    </div>}
    {result && showDetails && historyTab === "activity" && <section className="wallet-history">
      <div className="wallet-history-heading"><div><span className="section-kicker">SELECTED NETWORK INDEXER</span><h2>{chain?.name} Activity</h2></div><span>{feedTransactions.length} loaded</span></div>
      <div className="wallet-feed-filters">
        <label>Network<select value={feedChainFilter} onChange={e => setFeedChainFilter(e.target.value)}><option value="all">All networks</option>{CHAINS.map(item => <option value={String(item.id)} key={item.id}>{item.name}</option>)}</select></label>
        <label>Direction<select value={feedDirectionFilter} onChange={e => setFeedDirectionFilter(e.target.value)}><option value="all">All activity</option><option value="in">Incoming (IN)</option><option value="out">Outgoing (OUT)</option></select></label>
      </div>
      {Object.entries(feedErrors).map(([id, message]) => <div className="wallet-api-note" key={id}><strong>{CHAINS.find(item => item.id === Number(id))?.name || "Network"}:</strong> {message}</div>)}
      {feedLoading && <div className="wallet-api-note">Loading indexed activity…</div>}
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
      {feedCursors[chainId] && <button className="wallet-load-more" type="button" disabled={feedLoading} onClick={loadMoreMultichain}>Load next page</button>}
      <button className="wallet-load-more" type="button" disabled={feedLoading || fullHistoryLoading} onClick={loadFullLitVMHistory}>{fullHistoryLoading ? `Loading full ${chain?.name} history… ${fullHistoryProgress.toLocaleString()} loaded` : `Load ALL ${chain?.name} history`}</button>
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

    {result && historyTab === "token-analytics" && <section className="wallet-history wallet-token-analytics">
      <div className="wallet-history-heading"><div><span className="section-kicker">TOKEN PORTFOLIO ACTIVITY · {chain?.name?.toUpperCase()}</span><h2>Token Analytics</h2></div><span>{tokenAnalytics.length} tokens</span></div>
      <div className="wallet-token-balance-section">
        <div className="wallet-panel-heading"><div><span className="section-kicker">LIVE ERC-20 HOLDINGS</span><h3>Current token balances</h3></div><span>{tokenBalances.length} assets</span></div>
        {tokenBalancesLoading && <div className="wallet-api-note">Loading current token balances from {chain?.name}…</div>}
        {tokenBalancesError && <div className="wallet-api-note">Current balances unavailable: {tokenBalancesError}</div>}
        {!tokenBalancesLoading && !tokenBalancesError && tokenBalances.length === 0 && <div className="wallet-api-note">No non-zero ERC-20 balances were returned for this address on {chain?.name}.</div>}
        {tokenBalances.length > 0 && <div className="wallet-token-balance-list">
          {tokenBalances.map((item, index) => {
            const token = item.token || {};
            const decimalsValue = Number(token.decimals ?? 18);
            const decimals = Number.isFinite(decimalsValue) && decimalsValue >= 0 ? decimalsValue : 18;
            let balance = "Unavailable";
            try { balance = Number(formatUnits(BigInt(item.value || "0"), decimals)).toLocaleString(undefined, { maximumFractionDigits: 8 }); } catch {}
            const price = Number(token.exchange_rate);
            const numericBalance = Number(balance.replace(/,/g, ""));
            const usdValue = Number.isFinite(price) && price > 0 && Number.isFinite(numericBalance) ? numericBalance * price : null;
            const tokenAddress = token.address?.hash || token.address || token.address_hash || "";
            return <article className="wallet-token-balance-card" key={tokenAddress || index}>
              <div><strong>{token.symbol || token.name || "Unknown token"}</strong><span>{token.name || "ERC-20 token"}</span></div>
              <b>{balance} {token.symbol || ""}</b>
              <small>{usdValue == null ? "Price unavailable" : "$" + usdValue.toLocaleString(undefined, { maximumFractionDigits: 2 })}</small>
              {tokenAddress && <a href={item.explorer + "/address/" + tokenAddress} target="_blank" rel="noreferrer">Token contract <ExternalLink size={10}/></a>}
            </article>;
          })}
        </div>}
      </div>
      <div className="wallet-token-summary">
        <div><strong>{tokenAnalytics.length.toLocaleString()}</strong><span>Unique token contracts</span></div>
        <div><strong>{visibleTokenTransfers.length.toLocaleString()}</strong><span>Indexed transfer events</span></div>
        <div><strong>{tokenAnalytics.reduce((sum, token) => sum + token.incoming, 0).toLocaleString()}</strong><span>Incoming events</span></div>
        <div><strong>{tokenAnalytics.reduce((sum, token) => sum + token.outgoing, 0).toLocaleString()}</strong><span>Outgoing events</span></div>
      </div>
      {tokenLoading && <div className="wallet-api-note">Updating token activity…</div>}
      {tokenAnalytics.length === 0 && !tokenLoading && <div className="wallet-api-note">No indexed token transfer events were returned for {chain?.name}. This is not a wallet balance check and does not prove that the wallet holds no tokens.</div>}
      <div className="wallet-token-analytics-list">
        {tokenAnalytics.map(token => {
          let volume = "Unavailable";
          try { volume = Number(formatUnits(token.totalRaw, token.decimals)).toLocaleString(undefined, { maximumFractionDigits: 8 }); } catch {}
          return <article className="wallet-token-analytics-card" key={chainId + ":" + token.address.toLowerCase()}>
            <div className="wallet-token-analytics-head"><div><strong>{token.symbol}</strong><span>{token.name}</span></div><b>{token.transfers.toLocaleString()} events</b></div>
            <div className="wallet-token-analytics-stats">
              <div><small>Incoming</small><strong>{token.incoming.toLocaleString()}</strong></div>
              <div><small>Outgoing</small><strong>{token.outgoing.toLocaleString()}</strong></div>
              <div><small>Summed event amount</small><strong>{volume} {token.symbol}</strong></div>
              <div><small>Last activity</small><strong>{token.lastActivity ? new Date(token.lastActivity).toLocaleDateString() : "Unavailable"}</strong></div>
            </div>
            {token.address && <a href={token.explorer + "/address/" + token.address} target="_blank" rel="noreferrer">Token contract {short(token.address)} <ExternalLink size={11}/></a>}
          </article>;
        })}
      </div>
      <div className="wallet-api-note">This view groups indexed token transfer events by token contract on the selected network. “Summed event amount” adds the amounts of all returned events; it is not current balance or net holdings. Token prices and USD values are not included because a reliable price source is not connected.</div>
      {Object.keys(tokenCursors).length > 0 && <button className="wallet-load-more" type="button" disabled={tokenLoading} onClick={loadMoreTokenTransfers}>{tokenLoading ? "Loading…" : "Load more token transfers"}</button>}
    </section>}

    {result && historyTab === "defi" && <section className="wallet-defi">
      {chainId === 8453 && <div className="wallet-api-note">DeFi position scanning is not configured for Base in this build. Base transaction/NFT indexing is unavailable here, so an empty result would be misleading. Switch to LitVM LiteForge or GIWA Sepolia for the currently supported explorer-backed scan.</div>}
      <div className="wallet-history-heading">
        <div><span className="section-kicker">VERIFIED PROTOCOL SIGNALS · {chain?.name?.toUpperCase()}</span><h2>DeFi Analytics</h2></div>
        <span>{defiInteractions.length.toLocaleString()} candidate interactions</span>
      </div>
      <div className="wallet-defi-summary">
        <div><strong>{defiPositions.filter(item => item.status === "verified").length.toLocaleString()}</strong><span>Verified LP positions</span></div>
        <div><strong>{defiPositions.filter(item => item.status === "unreadable").length.toLocaleString()}</strong><span>Positions found, state unreadable</span></div>
        <div><strong>{defiPositions.filter(item => item.status === "verified" && item.usdValue != null).reduce((sum, item) => sum + item.usdValue, 0).toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 2 })}</strong><span>Verified priced LP value</span></div>
        <div><strong>{defiProtocols.length.toLocaleString()}</strong><span>Recognized protocol interactions</span></div>
      </div>
      <div className="wallet-defi-section-title"><h3>Current liquidity positions</h3><span>Live RPC state · {chain?.name}</span></div>
      {defiScanStatus === "scanning" && <div className="wallet-api-note">Сканируем receipts транзакций и проверяем балансы LP-позиций: {defiScanProgress.done.toLocaleString()} / {defiScanProgress.total.toLocaleString()}.</div>}
      {defiScanStatus === "error" && <div className="wallet-api-note">Сканирование завершилось ошибкой: {defiScanError}</div>}
      {defiScanStatus === "complete" && <div className="wallet-api-note">Текущий NFT-индекс: {defiNftDiscovery.status === "loaded" ? defiNftDiscovery.count.toLocaleString() + " NFT найдены" : "недоступен — " + defiNftDiscovery.error}. Текущие NFT проверяются независимо от глубины загруженной истории.</div>}
      {defiScanStatus === "complete" && defiPositions.length === 0 && <div className="wallet-api-note">В проверенных транзакциях не обнаружены подтверждённые V2 LP-балансы или V3 NFT-позиции. Staking, vault, lending и другие протоколы требуют отдельных адаптеров; их отсутствие здесь не подтверждено.</div>}
      {defiPositions.map((position, index) => <article className="wallet-defi-protocol-card" key={position.address + ":" + index}>
        <div className="wallet-defi-protocol-head">
          <div><strong>{position.protocol}</strong><a href={position.explorer + "/address/" + position.address} target="_blank" rel="noreferrer">{short(position.address)} <ExternalLink size={10}/></a></div>
          <b>{position.status === "verified" ? "Verified" : position.status === "detected" ? "Position detected · amounts unavailable" : "State unavailable"}</b>
        </div>
        {position.status === "verified" ? <>
          <div className="wallet-defi-protocol-meta"><span>{position.token0}: {position.amount0.toLocaleString(undefined, { maximumFractionDigits: 8 })}</span><span>{position.token1}: {position.amount1.toLocaleString(undefined, { maximumFractionDigits: 8 })}</span></div>
          <div className="wallet-defi-protocol-meta"><span>{position.type}</span><strong>{position.usdValue == null ? "USD price unavailable" : "$" + position.usdValue.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong></div>
        </> : position.status === "detected" ? <>
          {position.tokenId != null ? <>
            <div className="wallet-defi-protocol-meta"><span>{position.token0} / {position.token1} · Fee {position.fee} · Ticks {position.tickLower}–{position.tickUpper}</span></div>
            <div className="wallet-defi-protocol-meta"><span>NFT #{position.tokenId} · Liquidity {position.liquidity}</span><strong>Amounts not estimated</strong></div>
          </> : <>
            <div className="wallet-defi-protocol-meta"><span>{position.type}</span><strong>{position.amount0?.toLocaleString(undefined, { maximumFractionDigits: 8 }) ?? "Underlying amount unavailable"}</strong></div>
          </>}
          <div className="wallet-api-note">{position.detail}</div>
        </> : <div className="wallet-defi-protocol-meta"><span>{position.error || "Found from pool event logs; contract state could not be verified."}</span></div>}
      </article>)}
      {defiScanStatus === "idle" && <div className="wallet-api-note">Нажмите DeFi Analytics для проверки текущего on-chain состояния.</div>}
      {defiScanStatus === "complete" && defiProtocols.filter(protocol => !defiPositions.some(position => position.address.toLowerCase() === protocol.address.toLowerCase())).length > 0 && <div className="wallet-api-note">Протоколы, с которыми кошелёк взаимодействовал, но для которых текущая позиция не подтверждена: {defiProtocols.filter(protocol => !defiPositions.some(position => position.address.toLowerCase() === protocol.address.toLowerCase())).map(protocol => protocol.name + " (" + short(protocol.address) + ")").join(", ")}. Статус: протокол найден, адаптер чтения позиции не поддерживается. Это не считается активной позицией.</div>}
      <div className="wallet-defi-section-title"><h3>Detected DeFi interactions</h3><span>{possiblePositionActions.length} position-like calls</span></div>
      {possiblePositionActions.length > 0 && <div className="wallet-defi-history">
        {possiblePositionActions.map(item => <article className="wallet-defi-history-row" key={item.hash}>
          <span className="wallet-defi-type position">ACTION</span>
          <div className="wallet-defi-history-main">
            <strong>{item.protocolName}</strong>
            <span>{item.method} · {item.timestamp ? new Date(item.timestamp).toLocaleString() : "Time unavailable"}</span>
            <a href={item.explorer + "/address/" + item.address} target="_blank" rel="noreferrer">{short(item.address)} <ExternalLink size={10}/></a>
          </div>
          <a className="wallet-defi-tx-link" href={item.explorer + "/tx/" + item.hash} target="_blank" rel="noreferrer">Transaction <ExternalLink size={10}/></a>
        </article>)}
      </div>}
      <div className="wallet-defi-section-title"><h3>Recognized protocols and DEX</h3><span>{defiProtocols.length} contracts</span></div>
      {defiProtocols.length === 0 && <div className="wallet-api-note">В загруженной истории не найдено достаточно надёжных признаков DeFi-протоколов. Обычные вызовы приложений и токен-контрактов сюда не включаются.</div>}
      <div className="wallet-defi-protocol-list">
        {defiProtocols.map(protocol => <article className="wallet-defi-protocol-card" key={protocol.address}>
          <div className="wallet-defi-protocol-head">
            <div><strong>{protocol.name}</strong><a href={protocol.explorer + "/address/" + protocol.address} target="_blank" rel="noreferrer">{short(protocol.address)} <ExternalLink size={10}/></a></div>
            <b>{protocol.calls} calls</b>
          </div>
          <div className="wallet-defi-protocol-meta">
            <span>{protocol.dexCalls} DEX · {protocol.positionCalls} position actions</span>
            <span>Last: {protocol.lastActivity ? new Date(protocol.lastActivity).toLocaleDateString() : "Unavailable"}</span>
          </div>
        </article>)}
      </div>
      <div className="wallet-defi-section-title"><h3>Protocol interaction history</h3><span>{defiInteractions.length} loaded</span></div>
      <div className="wallet-defi-history">
        {defiInteractions.map(item => <article className="wallet-defi-history-row" key={item.hash}>
          <span className={"wallet-defi-type " + item.category.toLowerCase()}>{item.category}</span>
          <div className="wallet-defi-history-main">
            <strong>{item.protocolName}</strong>
            <span>{item.method} · {item.timestamp ? new Date(item.timestamp).toLocaleString() : "Time unavailable"}</span>
            <a href={item.explorer + "/address/" + item.address} target="_blank" rel="noreferrer">{short(item.address)} <ExternalLink size={10}/></a>
          </div>
          <a className="wallet-defi-tx-link" href={item.explorer + "/tx/" + item.hash} target="_blank" rel="noreferrer">Transaction <ExternalLink size={10}/></a>
        </article>)}
      </div>
      <div className="wallet-api-note">Фильтр исключает контракты токенов, показанные в Token Analytics. Название протокола определяется по известным именам и декодированным методам; неизвестные приложения и неподтверждённые контракты сюда не попадают. Список действий не равен текущим позициям или сумме средств.</div>
    </section>}
    {result && historyTab === "contracts" && <section className="wallet-contracts">
      <div className="wallet-history-heading">
        <div><span className="section-kicker">CONTRACT DEPLOYMENTS · {chain?.name?.toUpperCase()}</span><h2>Deployed Contracts</h2></div>
        <span>{deployedContracts.length} found</span>
      </div>
      <div className="wallet-contract-summary">
        <div><strong>{deployedContracts.length}</strong><span>Contracts deployed by this wallet</span></div>
        <div><strong>{deployedContracts.reduce((sum, item) => sum + item.interactions, 0).toLocaleString()}</strong><span>Calls to these contracts by this wallet</span></div>
      </div>
      {!contractsHistoryComplete && <div className="wallet-api-note">Список может быть неполным: загружено {analyticsTransactions.length.toLocaleString()} транзакций выбранной сети. Дождитесь окончания полной загрузки истории, чтобы увидеть все обнаруженные деплои и взаимодействия.</div>}
      {feedErrors[chainId] && <div className="wallet-api-note">История не загружена полностью: {feedErrors[chainId]}</div>}
      {contractsHistoryComplete && deployedContracts.length === 0 && <div className="wallet-api-note">В полной загруженной истории этой сети не найдено деплоев, отправленных с данного адреса.</div>}
      <div className="wallet-contract-list">
        {deployedContracts.map(contract => <article className="wallet-contract-card" key={contract.address}>
          <div className="wallet-contract-card-head"><div><span className="wallet-contract-name">{contract.name}</span><a href={chain.explorer + "/address/" + contract.address} target="_blank" rel="noreferrer">{short(contract.address)} <ExternalLink size={11}/></a></div><span className="wallet-contract-count">{contract.interactions} calls</span></div>
          <div className="wallet-contract-meta"><span>Deployed: {contract.deployedAt ? new Date(contract.deployedAt).toLocaleDateString() : "Date unavailable"}</span><span>Last interaction: {contract.lastInteraction ? new Date(contract.lastInteraction).toLocaleDateString() : "—"}</span></div>
          <a className="wallet-contract-deploy-link" href={chain.explorer + "/tx/" + contract.deploymentHash} target="_blank" rel="noreferrer">Deployment transaction <ExternalLink size={11}/></a>
        </article>)}
      </div>
      <div className="wallet-api-note">Счётчик calls учитывает транзакции этого кошелька, где адрес контракта указан получателем (to). Это не общее число транзакций контракта от всех пользователей сети.</div>
    </section>}
    {result && historyTab === "developer" && <section className="wallet-contracts">
      <div className="wallet-history-heading"><div><span className="section-kicker">ON-CHAIN BUILDER PROFILE · {chain?.name?.toUpperCase()}</span><h2>Developer Reputation</h2></div><span>{developerReport ? "Indexed report" : "Network-scoped"}</span></div>
      {developerLoading && <div className="wallet-api-note">Сканируем деплои и историю вызовов созданных контрактов. Для контрактов с большой историей это может занять время…</div>}
      {developerError && <div className="wallet-api-note">{developerError}</div>}
      {developerReport && <>
        <div className="wallet-contract-summary">
          <div><strong>{developerReport.score}/100</strong><span>Heuristic developer score · not a percentile</span></div>
          <div><strong>{developerReport.metrics.deployedContracts}</strong><span>Contracts deployed by wallet</span></div>
          <div><strong>{developerReport.metrics.personalCalls.toLocaleString()}</strong><span>Calls made by this wallet</span></div>
          <div><strong>{developerReport.metrics.uniqueUsers.toLocaleString()}</strong><span>Unique external users</span></div>
        </div>
        <div className="wallet-contract-summary">
          <div><strong>{developerReport.metrics.externalCalls.toLocaleString()}</strong><span>Calls made by other users</span></div>
          <div><strong>{developerReport.metrics.returningUsers.toLocaleString()}</strong><span>Returning external users</span></div>
          <div><strong>{developerReport.metrics.activeContracts.toLocaleString()}</strong><span>Contracts with observed calls</span></div>
          <div><strong>{developerReport.metrics.totalContractCalls.toLocaleString()}</strong><span>Total observed calls to deployed contracts</span></div>
        </div>
        <div className="wallet-api-note">Важно: деплой считается одной транзакцией кошелька и одним контрактом. Вызовы других адресов не прибавляются к числу транзакций кошелька — они учитываются отдельно как adoption и ecosystem activity.</div>
        <div className="wallet-api-note">Percentile пока не рассчитан: для честного ранга нужна индексированная выборка кошельков по всей сети. {developerReport.coverage.walletHistoryComplete && developerReport.coverage.contractHistoryComplete ? "История в пределах лимитов обработана полностью." : "Внимание: часть истории ограничена лимитами индексатора; показатели могут быть неполными."}</div>
        <div className="wallet-contract-list">
          {developerReport.contracts.map(contract => <article className="wallet-contract-card" key={contract.address}>
            <div className="wallet-contract-card-head"><div><span className="wallet-contract-name">{contract.name}</span><a href={chain.explorer + "/address/" + contract.address} target="_blank" rel="noreferrer">{short(contract.address)} <ExternalLink size={11}/></a></div><span className="wallet-contract-count">{contract.totalCallsObserved.toLocaleString()} observed calls</span></div>
            <div className="wallet-contract-meta"><span>Creator calls: {contract.callsByCreator.toLocaleString()}</span><span>Deployed: {contract.deployedAt ? new Date(contract.deployedAt).toLocaleDateString() : "Unavailable"}</span></div>
            <a className="wallet-contract-deploy-link" href={chain.explorer + "/tx/" + contract.deploymentHash} target="_blank" rel="noreferrer">Deployment transaction <ExternalLink size={11}/></a>
          </article>)}
        </div>
        <button className="wallet-load-more" type="button" disabled={developerLoading} onClick={loadDeveloperReport}>Refresh developer report</button>
      </>}
    </section>}
    {result && historyTab === "analytics" && <section className="wallet-analytics">
      <div className="wallet-analytics-hero">
        <div className="wallet-analytics-hero-copy">
          <span className="section-kicker">WALLET PERFORMANCE · SELECTED NETWORK ONLY</span>
          <h2>Activity overview</h2>
          <p>Статистика учитывает только выбранную сеть: {chain?.name} (chain ID {chainId}). Данные других сетей не смешиваются.</p>
        </div>
        <div className="wallet-analytics-live"><i/> {feedLoading ? "Syncing data" : "Indexer snapshot"} <span>{analyticsTransactions.length.toLocaleString()} {chain?.name} records</span></div>
      </div>
      <div className="wallet-analytics-kpis">
        <article className="wallet-analytics-kpi wallet-analytics-kpi-primary"><span className="wallet-kpi-label">TRANSACTIONS INDEXED</span><strong>{analyticsTransactions.length.toLocaleString()}</strong><small>Selected network · loaded records</small></article>
        <article className="wallet-analytics-kpi"><span className="wallet-kpi-label">ACTIVE DAYS</span><strong>{activeDays.toLocaleString()}</strong><small>Days with at least one transaction</small></article>
        <article className="wallet-analytics-kpi"><span className="wallet-kpi-label">ACTIVE WEEKS</span><strong>{activeWeeks.toLocaleString()}</strong><small>Weeks with recorded activity</small></article>
        <article className="wallet-analytics-kpi"><span className="wallet-kpi-label">ACTIVE MONTHS</span><strong>{activeMonths.toLocaleString()}</strong><small>Months with recorded activity</small></article>
      </div>
      <div className="wallet-analytics-timeline">
        <div className="wallet-timeline-point"><span className="wallet-timeline-dot first"/><div><small>OLDEST LOADED</small><strong>{formatObservedDate(oldestObserved)}</strong></div></div>
        <div className="wallet-timeline-line"><span>{observedSpanDays ? observedSpanDays.toLocaleString() + " days in loaded records" : "No date range yet"}</span></div>
        <div className="wallet-timeline-point last"><span className="wallet-timeline-dot last"/><div><small>LATEST LOADED</small><strong>{formatObservedDate(latestObserved)}</strong></div></div>
      </div>
      <div className="wallet-analytics-grid">
        <div className="wallet-analytics-panel wallet-analytics-panel-wide">
          <div className="wallet-panel-heading"><div><span className="section-kicker">CONSISTENCY</span><h3>Weekly activity</h3></div><span>Last 12 weeks</span></div>
          {analyticsTransactions.length === 0
            ? <div className="wallet-analytics-empty">Здесь появится динамика после загрузки истории транзакций.</div>
            : <div className="wallet-activity-bars">{weeklyActivity.map(item => <div className="wallet-activity-bar-col" key={item.key} title={item.label + ": " + item.count + " transactions"}><div className="wallet-activity-bar-track"><i style={{ height: (item.count ? Math.max(5, item.count / maxWeeklyActivity * 100) : 2) + "%" }}/></div><small>{item.label}</small></div>)}</div>}
        </div>
        <div className="wallet-analytics-panel">
          <div className="wallet-panel-heading"><div><span className="section-kicker">NETWORK COVERAGE</span><h3>{chain?.name} history</h3></div><span>Loaded records</span></div>
          <div className="wallet-network-breakdown">{chainActivityCounts.filter(item => item.id === chainId).map(item => <div key={item.id} className="wallet-analytics-network-row"><i style={{ background: item.color }}/><span>{item.name}<small>{item.status} · {formatObservedDate(item.oldest)} — {formatObservedDate(item.latest)}</small></span><strong>{item.count.toLocaleString()}</strong></div>)}</div>
          <div className="wallet-network-total"><span>{chain?.name} indexed</span><strong>{analyticsTransactions.length.toLocaleString()}</strong></div>
        </div>
      </div>
      <div className="wallet-analytics-panel wallet-calendar-panel">
        <div className="wallet-panel-heading"><div><span className="section-kicker">HISTORY MAP</span><h3>Daily activity</h3></div><span>Last 12 months · local time</span></div>
        {analyticsTransactions.length === 0
          ? <div className="wallet-analytics-empty">Календарь появится, когда индексатор вернёт историю выбранной сети.</div>
          : <div className="wallet-calendar-wrap">
              <div className="wallet-calendar-months">{activityMonthLabels.map(month => <span key={month.key}>{month.label}</span>)}</div>
              <div className="wallet-calendar-layout"><div className="wallet-calendar-weekdays"><span>Mon</span><span>Wed</span><span>Fri</span></div><div className="wallet-calendar">{activityCalendarDays.map(day => <span key={day.key} className={"wallet-calendar-day" + (day.count ? " level-" + Math.min(4, Math.ceil(day.count / maxDayActivity * 4)) : "")} title={day.key + ": " + day.count + " transactions"} aria-label={day.key + ": " + day.count + " transactions"}/>)}</div></div>
              <div className="wallet-calendar-legend"><span>Less</span>{[0,1,2,3,4].map(level => <i key={level} className={level ? "level-" + level : ""}/>)}<span>More</span></div>
            </div>}
      </div>
      <div className="wallet-analytics-panel wallet-monthly-panel">
        <div className="wallet-panel-heading"><div><span className="section-kicker">LONG-TERM TREND</span><h3>Monthly activity</h3></div><span>Last 12 months</span></div>
        <div className="wallet-monthly-chart">{monthlyActivity.map(item => <div key={item.key} title={item.label + ": " + item.count + " transactions"}><strong>{item.count ? item.count.toLocaleString() : ""}</strong><i style={{ height: (item.count ? Math.max(4, item.count / maxMonthlyActivity * 100) : 2) + "%" }}/><small>{item.label}</small></div>)}</div>
      </div>
      <p className="wallet-analytics-note">{hasPartialHistory
        ? "История LitVM может быть неполной, пока не загружены все страницы. Нажмите “Load ALL history”: статистика будет обновляться по мере загрузки. Если API вернёт ошибку, сайт покажет её и не будет выдавать частичные данные за полную историю."
        : "Показан диапазон дат среди загруженных записей выбранной сети. Полнота подтверждается только после завершения постраничной загрузки без ошибок."}</p>
    </section>}
    <div className="wallet-intel-footnote">Проверка адреса не требует подключения кошелька и не запрашивает подпись или транзакцию. Base — mainnet; LitVM и GIWA — testnet.</div>
  </section>;
}
