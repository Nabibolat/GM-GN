# GM-GN Developer Reputation API

This Cloudflare Worker exposes GET /api/developer/:chainId/:address.

Supported networks: Base (8453), LitVM LiteForge (4441), GIWA Sepolia (91342). It uses public Blockscout-compatible v2 APIs and keeps explorer requests server-side.

## Deploy

1. Install Wrangler: npm install -g wrangler.
2. From this directory run wrangler login.
3. Deploy with wrangler deploy.
4. Copy the Worker URL and set VITE_DEVELOPER_API_URL in the frontend build environment (for GitHub Pages, add it as a repository Actions variable; it is a public endpoint URL).
5. Redeploy the frontend.

No private key or explorer API key is required by this initial adapter. If an explorer later requires a key, store it as a Worker secret with wrangler secret put EXPLORER_API_KEY; never use a VITE_ variable for secrets.

## Metric rules

- A top-level deployment is identified only when the wallet is the transaction sender, the transaction has no to address, and created_contract is present.
- Each deployment remains one wallet transaction and one created contract.
- Calls made by other addresses are contract/ecosystem activity, never wallet transactions.
- personalCalls counts calls from the wallet to its deployed contracts.
- uniqueUsers and returningUsers count external callers across those contracts.
- The initial score is a transparent heuristic, not a validated reputation grade.
- Percentile is intentionally null. A valid per-network percentile needs a network-wide indexed cohort and a defined sampling window; comparing only wallets queried so far would be misleading.

## Coverage and limits

The Worker scans up to 100 deployments and up to 50 explorer pages per contract. The response exposes completeness flags. High-activity wallets may therefore have partial ecosystem metrics. Public explorer APIs may rate-limit requests. Production hardening should add Cloudflare rate limiting/cache and persistent D1 cohort indexing before publishing percentiles.
