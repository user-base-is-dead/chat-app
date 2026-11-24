import styles from './WalletForm.module.css'
import AddOptions from '../components/AddOptions'
import ScreenHeader from '../components/ScreenHeader'

function AddWalletPage({ onChoose, onBack }) {
    return (
        <div className={styles.page}>
            <ScreenHeader title="Add wallet" onBack={onBack} />
            <AddOptions onChoose={onChoose} />
        </div>
    )
}

export default AddWalletPage
