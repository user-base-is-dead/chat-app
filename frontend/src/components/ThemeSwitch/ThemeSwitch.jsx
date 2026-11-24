import { useState } from 'react'
import styles from './ThemeSwitch.module.css'
import DeviceIcon from '../Icons/DeviceIcon'
import MoonIcon from '../Icons/MoonIcon'
import SunIcon from '../Icons/SunIcon'
import { getThemeChoice, setThemeChoice } from '../../utils/theme'

const options = [
    { id: 'system', label: 'System', Icon: DeviceIcon },
    { id: 'light', label: 'Day', Icon: SunIcon },
    { id: 'dark', label: 'Night', Icon: MoonIcon },
]

function ThemeSwitch({ className }) {
    const [choice, setChoice] = useState(getThemeChoice)

    const choose = (next) => {
        setThemeChoice(next)
        setChoice(next)
    }

    return (
        <div className={className ? `${styles.switch} ${className}` : styles.switch} role="group" aria-label="Appearance">
            {options.map(({ id, label, Icon }) => (
                <button
                    key={id}
                    className={id === choice ? `${styles.option} ${styles.active}` : styles.option}
                    type="button"
                    title={label}
                    aria-label={label}
                    aria-pressed={id === choice}
                    onClick={() => choose(id)}
                >
                    <Icon />
                </button>
            ))}
        </div>
    )
}

export default ThemeSwitch
