import styles from './AddOptions.module.css'
import ChevronIcon from '../../../../components/Icons/ChevronIcon'
import PlusIcon from '../../../../components/Icons/PlusIcon'
import { KeyIcon } from './WalletIcons'

const options = [
    { screen: 'create', title: 'Create new wallet', text: 'Make a new wallet with its own 12 words', Icon: PlusIcon },
    { screen: 'import', title: 'Add existing wallet', text: 'Use the 12 words of a wallet you already have', Icon: KeyIcon },
]

function AddOptions({ onChoose }) {
    return (
        <div className={styles.options}>
            {options.map(({ screen, title, text, Icon }) => (
                <button key={screen} className={styles.option} type="button" onClick={() => onChoose(screen)}>
                    <span className={styles.icon}><Icon /></span>
                    <span className={styles.text}>
                        <span className={styles.title}>{title}</span>
                        <span className={styles.hint}>{text}</span>
                    </span>
                    <ChevronIcon />
                </button>
            ))}
        </div>
    )
}

export default AddOptions
