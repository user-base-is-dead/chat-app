const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }

export function SendOutIcon() {
    return <svg width="22" height="22" viewBox="0 0 24 24" {...line}><path d="M7 17 17 7M9 7h8v8" /></svg>
}

export function ReceiveIcon() {
    return <svg width="22" height="22" viewBox="0 0 24 24" {...line}><path d="M17 7 7 17M15 17H7V9" /></svg>
}

export function SwapIcon() {
    return <svg width="22" height="22" viewBox="0 0 24 24" {...line}><path d="M4 9h15M15 5l4 4-4 4M20 15H5M9 19l-4-4 4-4" /></svg>
}

export function ShieldIcon() {
    return <svg width="22" height="22" viewBox="0 0 24 24" {...line}><path d="M12 3.5 5 6.5v5c0 4.2 2.900 7.600 7 9 4.100-1.400 7-4.800 7-9v-5l-7-3ZM9 12l2.200 2.200L15.500 10" /></svg>
}

export function KeyIcon() {
    return <svg width="22" height="22" viewBox="0 0 24 24" {...line}><circle cx="8" cy="15.5" r="4" /><path d="m11 12.5 8-8M16 7.5l2.5 2.5M13.5 10l2 2" /></svg>
}

export function RestoreIcon() {
    return <svg width="22" height="22" viewBox="0 0 24 24" {...line}><path d="M4 12a8 8 0 1 0 2.5-5.8M4 4.5V9h4.5" /></svg>
}

export function HistoryIcon() {
    return <svg width="22" height="22" viewBox="0 0 24 24" {...line}><path d="M4 12a8 8 0 1 0 2.500-5.800M4 4.500V9h4.500M12 8v4.500l3 1.800" /></svg>
}

export function WalletIcon() {
    return <svg width="22" height="22" viewBox="0 0 24 24" {...line}><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17v3M4 7.5V17a2.5 2.5 0 0 0 2.5 2.5h12A1.5 1.5 0 0 0 20 18V9.500A1.500 1.500 0 0 0 18.500 8H6.500M16.500 13.750h.01" /></svg>
}

export function AllNetworksIcon() {
    return <svg width="22" height="22" viewBox="0 0 24 24" {...line}><circle cx="12" cy="12" r="8" /><path d="M4 12h16M12 4c2.4 2.3 3.5 5 3.5 8s-1.1 5.7-3.5 8c-2.4-2.3-3.5-5-3.5-8s1.1-5.7 3.5-8" /></svg>
}

export function MoreNetworksIcon() {
    return <svg width="22" height="22" viewBox="0 0 24 24" {...line} strokeWidth="2.6"><path d="M6 12h.01M12 12h.01M18 12h.01" /></svg>
}
