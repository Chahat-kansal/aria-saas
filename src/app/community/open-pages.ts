/** EXTERNAL-LINKS — the community pages a poster, a QR code or a shared link leads to. See CommunityGate. */
const OPEN = [/^\/community\/(?!create|discover|dm|live|market|me|notifications|posts|reels|saved|search|u)([^/]+)(\/leaderboard)?$/, /^\/community\/posts\/[^/]+$/, /^\/community\/reels$/, /^\/community\/live\/(?!broadcast)[^/]+$/]
export const opensForAnyone = (path: string): boolean => OPEN.some(r => r.test(path.replace(/\/$/, '')))
