import { useEffect, useState } from "react";
import { JsonRpcProvider, formatEther, isAddress } from "ethers";
import { Search, RefreshCw, ExternalLink, Wallet, Clock3, Activity, ShieldCheck, AlertCircle } from "lucide-react";

const CHAINS = [
  { id: 8453, name: "Base", type: "Mainnet", symbol: "ETH", rpc: "https://mainnet.base.org", explorer: "https://basescan.org", color: "#315eea" },
  { id: 4441, name: "LitVM LiteForge", type: "Testnet", symbol: "zkLTC", rpc: "https://rpc.testnet.liteforge.zeeve.net/", explorer: "https://explorer.testnet.liteforge.zeeve.net", color: "#7a62d8" },
  { id: 91342, name: "GIWA Sepolia", type: "Testnet", symbol: "ETH", rpc: "https://sepolia-rpc.giwa.io", explorer: "https://sepolia-explorer.giwa.io", color: "#269c75" }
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
  const chain = CHAINS.find(item => item.id === chainId);

  useEffect(() => { if (connectedAccount) setAddress(connectedAccount); }, [connectedAccount]);

  async function checkWallet(event) {
    event?.preventDefault();
    setError("");
    setResult(null);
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
    } catch (e) {
      setError(e?.shortMessage || e?.message || "Не удалось получить данные RPC. Попробуйте позже.");
    } finally {
      provider.destroy();
      setLoading(false);
    }
  }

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
        <div className="wallet-metric"><Activity size={17}/><strong>{result.nonce.toLocaleString()}</strong><span>Outgoing transaction count (nonce)</span></div>
        <div className="wallet-metric"><Clock3 size={17}/><strong>Block {result.blockNumber.toLocaleString()}</strong><span>Latest network block at check</span></div>
        <div className="wallet-metric"><ShieldCheck size={17}/><strong>{result.accountType}</strong><span>Address type</span></div>
      </div>
      <div className="wallet-data-note">Данные получены напрямую из публичного RPC {result.chain.name}. Nonce — счётчик исходящих транзакций аккаунта, а не число всех входящих и исходящих операций.</div>
      {checkedAt && <div className="wallet-checked-at">Updated {checkedAt.toLocaleString()}</div>}
    </div>}

    <div className="wallet-coming">
      <div className="wallet-coming-title"><Activity size={18}/><strong>Advanced analytics</strong><span>Next phase</span></div>
      <div className="wallet-coming-grid">
        <div><strong>Wallet age & activity calendar</strong><span>First transaction, active days, weeks and months.</span></div>
        <div><strong>Token & contract interactions</strong><span>Token transfers, unique contracts and dApp history.</span></div>
        <div><strong>Bridge & multichain history</strong><span>Cross-chain activity and bridge volume.</span></div>
        <div><strong>GM-GN profile</strong><span>GM/GN count, streaks, badges and greeting history.</span></div>
      </div>
      <p>Исторические метрики пока не показываются: для них нужен индексатор транзакций с подтверждённым API для каждой сети. Недоступные данные не обозначаются как ноль.</p>
    </div>
    <div className="wallet-intel-footnote">Проверка адреса не требует подключения кошелька и не запрашивает подпись или транзакцию. Base — mainnet; LitVM и GIWA — testnet.</div>
  </section>;
}
