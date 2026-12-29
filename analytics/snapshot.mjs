// Computes per-repo cumulative GitHub stats (release-asset downloads, stars,
// forks) and POSTs them to the analytics ingest endpoint. Run daily by the
// GitHub Action (.github/workflows/analytics-snapshot.yml in cagemetrics-web)
// and usable locally to seed.
//
//   GH_TOKEN=$(gh auth token) CM_KEY=<STATS_KEY> node snapshot.mjs
//
// Env: GH_TOKEN (GitHub token), CM_KEY (Worker STATS_KEY),
//      GH_USER (default RyanSeanPhillips), INGEST_URL (default prod).
const token = process.env.GH_TOKEN;
const key = process.env.CM_KEY;
const user = process.env.GH_USER || 'RyanSeanPhillips';
const ingest = process.env.INGEST_URL || 'https://ryansphillips.com/px/gh/ingest';
const H = { 'User-Agent': 'cm-snapshot', Accept: 'application/vnd.github+json', ...(token ? { Authorization: 'Bearer ' + token } : {}) };

async function main() {
  const repos = [];
  for (let page = 1; page <= 5; page++) {
    const r = await fetch(`https://api.github.com/users/${user}/repos?per_page=100&page=${page}&type=owner&sort=pushed`, { headers: H });
    if (!r.ok) throw new Error('repos ' + r.status + ' ' + (await r.text()).slice(0, 200));
    const a = await r.json();
    repos.push(...a.filter((x) => !x.fork));
    if (a.length < 100) break;
  }
  const out = [];
  for (const repo of repos) {
    let downloads = 0;
    for (let page=1;;page++) {
      const r=await fetch(`https://api.github.com/repos/${repo.full_name}/releases?per_page=100&page=${page}`,{headers:H});
      if(!r.ok)throw Error('GitHub release lookup failed ('+r.status+')');
      const releases=await r.json();
      for(const release of releases)for(const asset of release.assets)downloads+=asset.download_count;
      if(releases.length<100)break;
    }
    out.push({ repo: repo.full_name, downloads, stars: repo.stargazers_count || 0, forks: repo.forks_count || 0 });
  }
  if(!out.length || !key)throw Error('Missing repository data or upload credential');
  const res = await fetch(ingest, { method: 'POST', redirect: 'error', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(out) });
  if (!res.ok) throw new Error('Snapshot upload failed (' + res.status + ')');
  if((await res.json()).stored!==out.length)throw Error('Incomplete snapshot upload');
  console.log('repos:', out.length, '| with downloads:', out.filter((x) => x.downloads > 0).map((x) => `${x.repo}:${x.downloads}`).join(', ') || 'none');
}
main().catch((e) => { console.error(String(e)); process.exit(1); });
