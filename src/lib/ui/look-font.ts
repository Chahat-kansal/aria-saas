import { Inter } from 'next/font/google'
/** NEW LOOK — one family for the whole product, the till's own. Downloaded only when a page uses it. */
export const lookFont = Inter({ subsets: ['latin'], variable: '--font-look', display: 'swap', preload: false })
