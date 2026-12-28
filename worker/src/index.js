const CHAINS = {
  "8453": { name: "Base", api: "https://base.blockscout.com/api/v2" },
  "4441": { name: "LitVM LiteForge", api: "https://explorer.testnet.liteforge.zeeve.net/api/v2" },
  "91342": { name: "GIWA Sepolia", api: "https://sepolia-explorer.giwa.io/api/v2" }
};
const ZERO = "0x0000000000000000000000000000000000000000";
const PAGE_LIMIT = 100;
const MAX_CONTRACTS = 100;
const MAX_PAGES_PER_CONTRACT = 50;
function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "content-type"
  }});
}
async function page(api, path, cursor) {
  const url = new URL(api + path);
  if (cursor) Object.entries(cursor).forEach(([k, v]) => url.searchParams.set(k, String(v)));
  const response = await fetch(url, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error("Explorer API HTTP " + response.status);
  const body = await response.json();
  if (!Array.isArray(body.items)) throw new Error("Unexpected explorer response");
  return body;
}
async function allPages(api, path, limit = PAGE_LIMIT) {
  const items = [];
  let cursor = null;
  let pages = 0;
  do {
    const body = await page(api, path, cursor);
    items.push(...body.items);
    cursor = body.next_page_params || null;
    pages += 1;
    if (pages >= limit && cursor) return { items, complete: false };
  } while (cursor);
  return { items, complete: true };
}
function addressOf(value) { return String(value?.hash || value || "").toLowerCase(); }
function scoreFor(deployments, uniqueUsers, returningUsers, activeContracts) {
  const cappedLog = (value, cap) => Math.min(1, Math.log1p(value) / Math.log1p(cap));
  return Math.round(100 * (0.30 * cappedLog(deployments, 10) + 0.30 * cappedLog(uniqueUsers, 500) + 0.25 * cappedLog(returningUsers, 100) + 0.15 * cappedLog(activeContracts, 10)));
}
export default {
  async fetch(request) {
    if (request.method === "OPTIONS") return new Response(null, { headers: {
      "access-control-allow-origin": "*", "access-control-allow-methods": "GET, OPTIONS", "access-control-allow-headers": "content-type"
    }});
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/api\/developer\/(\d+)\/(0x[a-fA-F0-9]{40})$/);
    if (request.method !== "GET" || !match) return json({ error: "Use GET /api/developer/:chainId/:address" }, 404);
    const [, chainId, rawAddress] = match;
    const chain = CHAINS[chainId];
    if (!chain) return json({ error: "Unsupported chain ID" }, 400);
    const wallet = rawAddress.toLowerCase();
    try {
      const history = await allPages(chain.api, "/addresses/" + wallet + "/transactions");
      const deploymentsByAddress = new Map();
      for (const tx of history.items) {
        const created = addressOf(tx.created_contract);
        if (addressOf(tx.from) === wallet && !addressOf(tx.to) && created && created !== ZERO) {
          deploymentsByAddress.set(created, { address: created, name: tx.created_contract?.name || tx.created_contract?.metadata?.name || "Smart contract", deployedAt: tx.timestamp || null, deploymentHash: tx.hash });
        }
      }
      const contracts = [...deploymentsByAddress.values()];
      const users = new Map();
      let totalContractCalls = 0;
      let personalCalls = 0;
      let contractHistoryComplete = true;
      let contractsScanned = 0;
      for (const contract of contracts.slice(0, MAX_CONTRACTS)) {
        const result = await allPages(chain.api, "/addresses/" + contract.address + "/transactions", MAX_PAGES_PER_CONTRACT);
        contractsScanned += 1;
        if (!result.complete) contractHistoryComplete = false;
        let calls = 0;
        let creatorCalls = 0;
        for (const tx of result.items) {
          if (addressOf(tx.to) !== contract.address) continue;
          const caller = addressOf(tx.from);
          if (!caller || caller === ZERO) continue;
          calls += 1;
          if (caller === wallet) { personalCalls += 1; creatorCalls += 1; }
          else users.set(caller, (users.get(caller) || 0) + 1);
        }
        contract.callsByCreator = creatorCalls;
        contract.totalCallsObserved = calls;
        totalContractCalls += calls;
      }
      if (contracts.length > MAX_CONTRACTS) contractHistoryComplete = false;
      const uniqueUsers = users.size;
      const returningUsers = [...users.values()].filter(count => count > 1).length;
      const activeContracts = contracts.filter(item => (item.totalCallsObserved || 0) > 0).length;
      const externalCalls = [...users.values()].reduce((sum, count) => sum + count, 0);
      return json({
        chainId: Number(chainId), chain: chain.name, address: wallet,
        metrics: { deployedContracts: contracts.length, personalCalls, totalContractCalls, externalCalls, uniqueUsers, returningUsers, activeContracts, contractsScanned },
        contracts,
        score: scoreFor(contracts.length, uniqueUsers, returningUsers, activeContracts),
        percentile: null,
        percentileStatus: "unavailable_until_network_cohort_indexing",
        coverage: { walletHistoryComplete: history.complete, contractHistoryComplete, maxContracts: MAX_CONTRACTS, maxPagesPerContract: MAX_PAGES_PER_CONTRACT },
        methodology: "A deployment is one wallet transaction and one contract. Calls made by other addresses are ecosystem activity, not wallet transactions. Percentile is withheld until a network-wide cohort has been indexed."
      });
    } catch (error) {
      return json({ error: error?.message || "Indexer request failed" }, 502);
    }
  }
};
