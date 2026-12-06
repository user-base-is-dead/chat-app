import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import styles from './WalletListPage.module.css'
import SettingsIcon from '../../../../components/Icons/SettingsIcon'
import PlusIcon from '../../../../components/Icons/PlusIcon'
import AddOptions from '../components/AddOptions'
import WalletRow from '../components/WalletRow'

const SLIDE = { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }

function useRowSlide(rows, order) {
    const places = useRef(new Map())
    useLayoutEffect(() => {
        const list = rows.current
        if (!list) return
        const nodes = [...list.querySelectorAll('[data-wallet-row]')]
        const before = places.current
        places.current = new Map(nodes.map((node) => [node.dataset.walletRow, node.offsetTop]))
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
        for (const node of nodes) {
            const old = before.get(node.dataset.walletRow)
            const shift = old === undefined ? 0 : old - node.offsetTop
            if (shift) node.animate([{ transform: `translateY(${shift}px)` }, { transform: 'translateY(0)' }], SLIDE)
        }
    }, [rows, order])
}

function WalletListPage({ wallets, testnet, totalOf, list, activeId, onSettings, onList, onOpenWallet, onAdd, onReorder, orderError }) {
    const [adding, setAdding] = useState(false)
    const [reordering, setReordering] = useState(false)
    const [dragging, setDragging] = useState(null)
    const drag = useRef(null)
    const rows = useRef(null)
    const trigger = useRef(null)
    const picker = useRef(null)

    useEffect(() => {
        if (!adding) return
        const outside = (event) => {
            if (!picker.current?.contains(event.target)) setAdding(false)
        }
        const escape = (event) => {
            if (event.key !== 'Escape') return
            event.stopPropagation()
            setAdding(false)
            trigger.current?.focus()
        }
        document.addEventListener('pointerdown', outside)
        document.addEventListener('focusin', outside)
        document.addEventListener('keydown', escape, true)
        return () => {
            document.removeEventListener('pointerdown', outside)
            document.removeEventListener('focusin', outside)
            document.removeEventListener('keydown', escape, true)
        }
    }, [adding])

    const deleted = wallets.filter((wallet) => wallet.deletedAt)
    const showDeleted = list === 'deleted'
    const shown = showDeleted ? deleted : wallets.filter((wallet) => !wallet.deletedAt)

    const canReorder = !showDeleted && shown.length > 1
    const editing = canReorder && reordering
    useRowSlide(rows, shown.map(wallet => wallet.id).join(','))

    const move = (id, index, commit = false) => {
        const ids = shown.map(wallet => wallet.id)
        const source = ids.indexOf(id)
        if (source < 0 || index < 0 || index >= ids.length || source === index) return
        ids.splice(source, 1)
        ids.splice(index, 0, id)
        onReorder(ids, commit)
    }

    const startDrag = (event, id) => {
        if (event.button !== 0 || !event.isPrimary) return
        event.currentTarget.closest('[data-wallet-list]').setPointerCapture(event.pointerId)
        drag.current = { id, pointerId: event.pointerId }
        setDragging(id)
    }

    const trackDrag = (event) => {
        const active = drag.current
        if (!active || active.pointerId !== event.pointerId) return
        const list = event.currentTarget
        const bounds = list.getBoundingClientRect()
        if (event.clientY < bounds.top + 26) list.scrollTop -= 14
        else if (event.clientY > bounds.bottom - 26) list.scrollTop += 14

        const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-wallet-row]')
        if (!target || !list.contains(target)) return
        const from = shown.findIndex(wallet => wallet.id === active.id)
        const to = shown.findIndex(wallet => wallet.id === target.dataset.walletRow)
        const row = target.getBoundingClientRect()
        const middle = row.top + row.height / 2
        if ((to > from && event.clientY >= middle) || (to < from && event.clientY <= middle)) move(active.id, to)
    }

    const endDrag = (event) => {
        if (event.pointerId !== drag.current?.pointerId) return
        drag.current = null
        onReorder(null, true)
        setDragging(null)
    }

    return (
        <div className={styles.list}>
            <div className={styles.header}>
                <h1 className={styles.title}>Crypto Wallet</h1>
                {!showDeleted && (
                    <div ref={picker} className={styles.picker}>
                        <button ref={trigger} className={styles.round} type="button" aria-label="Add wallet" aria-expanded={adding} onClick={() => setAdding(!adding)}>
                            <PlusIcon />
                        </button>
                        {adding && (
                            <div className={styles.popover}>
                                <AddOptions onChoose={(screen) => { setAdding(false); onAdd(screen) }} />
                            </div>
                        )}
                    </div>
                )}
            </div>
            <div className={styles.listTools}>
            <div className={styles.tabs} role="group" aria-label="Wallet lists">
                {window.WalletHost && <span className={styles.tabIndicator} aria-hidden="true" style={{ transform: `translateX(${showDeleted ? 100 : 0}%)` }} />}
                {[['active', 'Wallets'], ['deleted', 'Deleted']].map(([id, label]) => (
                    <button key={id} type="button" aria-pressed={list === id} onClick={() => {
                        if (list === id) return
                        setReordering(false)
                        onList(id)
                    }}>
                        {label}
                    </button>
                ))}
            </div>
                {canReorder && <button className={styles.reorder} type="button" aria-pressed={editing} onClick={() => setReordering(value => !value)}>{editing ? 'Done' : 'Reorder'}</button>}
                <button className={styles.round} type="button" aria-label="Wallet settings" title="Wallet settings" onClick={onSettings}><SettingsIcon /></button>
            </div>
            {orderError && <p role="alert" className={styles.notice}>{orderError}</p>}
            {testnet && <p className={styles.notice}>Testnet. These coins are for testing and have no real value. Do not send real coins here.</p>}
            <div ref={rows} key={window.WalletHost ? list : undefined} className={styles.rows} data-wallet-list={list}
                onPointerMove={trackDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}>
                {shown.map((wallet, index) => (
                    <div key={wallet.id} className={styles.walletItem} data-wallet-row={wallet.id} data-dragging={dragging === wallet.id || undefined}>
                        <WalletRow wallet={wallet} total={totalOf(wallet.id)}
                            active={wallet.id === activeId} onOpen={() => onOpenWallet(wallet.id)} />
                        {editing && <button className={styles.drag} type="button" aria-label={`Reorder ${wallet.name}`}
                            aria-description="Drag or use the up and down arrow keys"
                            onPointerDown={(event) => startDrag(event, wallet.id)}
                            onKeyDown={(event) => {
                                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                                event.preventDefault()
                                event.stopPropagation()
                                move(wallet.id, index + (event.key === 'ArrowUp' ? -1 : 1), true)
                            }}><span aria-hidden="true" /></button>}
                    </div>
                ))}
                {shown.length === 0 && <p className={styles.empty}>{showDeleted ? 'No deleted wallets' : 'No wallets yet'}</p>}
            </div>

        </div>
    )
}

export default WalletListPage
