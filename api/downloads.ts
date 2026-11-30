// Vercel Function: GET /api/downloads
// Adds up how many times the desktop installers were downloaded from GitHub Releases.
// The response is cached on Vercel's CDN for an hour, so GitHub is asked at most about
// once an hour no matter how many people visit (its anonymous limit is 60 requests an hour).

const RELEASES = 'https://api.github.com/repos/yusufdinc974/LinguaReader/releases?per_page=100';

// Only real installers count. latest*.yml files are fetched by the app's update check
// on every launch, and .blockmap/.zip files are used by the updater, so they'd inflate the number.
const platforms: Array<[platform: 'windows' | 'mac' | 'linux', pattern: RegExp]> = [
    ['windows', /\.exe$/i],
    ['mac', /\.dmg$/i],
    ['linux', /\.(AppImage|deb)$/i],
];

interface Asset { name: string; download_count: number }
interface Release { draft?: boolean; assets?: Asset[] }

export async function GET(): Promise<Response> {
    const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'linguareader-web',
    };
    // Optional: set GITHUB_TOKEN in Vercel to raise GitHub's rate limit.
    if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

    const byPlatform = { windows: 0, mac: 0, linux: 0 };
    try {
        for (let page = 1; page <= 10; page++) {
            const res = await fetch(`${RELEASES}&page=${page}`, { headers });
            if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
            const releases = (await res.json()) as Release[];
            for (const r of releases) {
                if (r.draft) continue;
                for (const a of r.assets ?? []) {
                    const hit = platforms.find(([, p]) => p.test(a.name));
                    if (hit) byPlatform[hit[0]] += a.download_count;
                }
            }
            if (releases.length < 100) break;
        }
    } catch (err) {
        return Response.json(
            { error: String(err) },
            // Don't cache failures for long, so the next visitor gets a fresh try.
            { status: 502, headers: { 'Cache-Control': 'public, s-maxage=60' } },
        );
    }

    const total = byPlatform.windows + byPlatform.mac + byPlatform.linux;
    return Response.json(
        { total, byPlatform, updated: new Date().toISOString() },
        { headers: { 'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400' } },
    );
}
