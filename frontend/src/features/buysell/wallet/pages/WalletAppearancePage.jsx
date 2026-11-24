import { useState } from 'react'
import ScreenHeader from '../components/ScreenHeader'
import { setThemeChoice } from '../../../../utils/theme'
import styles from './WalletDetailPage.module.css'

export default function WalletAppearancePage({ onBack }) {
    const [active, setActive] = useState(() => document.documentElement.dataset.theme)
    function choose(theme) {
        setThemeChoice(theme)
        window.WalletHost?.chooseDark(theme === 'dark')
        setActive(theme)
    }
    return (
        <div className={styles.page}>
            <ScreenHeader title="Settings" onBack={onBack} />
            <section aria-label="Appearance">
                <h3>Appearance</h3>
                <div className={styles.group}>
                    {['light', 'dark'].map(theme => (
                        <button key={theme} className={styles.row} type="button" aria-pressed={active === theme} onClick={() => choose(theme)}>
                            {theme === 'dark' ? 'Dark' : 'Light'}
                            {active === theme && <span aria-hidden="true">✓</span>}
                        </button>
                    ))}
                </div>
            </section>
        </div>
    )
}
