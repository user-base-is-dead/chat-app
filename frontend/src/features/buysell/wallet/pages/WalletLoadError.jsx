import { Component } from 'react'
import styles from './WalletPage.module.css'
import RetryButton from '../components/RetryButton'

export default function WalletLoadError({ onRetry }) {
    return (
        <div className={styles.center} role="alert">
            <p>The wallet could not be loaded. Try again.</p>
            <RetryButton onRetry={onRetry} />
        </div>
    )
}

export class WalletErrorBoundary extends Component {
    state = { failed: false, attempt: 0 }

    static getDerivedStateFromError() {
        return { failed: true }
    }

    componentDidCatch() {
        this.props.onError?.()
    }

    retry = () => this.setState(({ attempt }) => ({ failed: false, attempt: attempt + 1 }))

    render() {
        const { failed, attempt } = this.state
        return failed ? <WalletLoadError onRetry={this.retry} /> : this.props.children(attempt)
    }
}
