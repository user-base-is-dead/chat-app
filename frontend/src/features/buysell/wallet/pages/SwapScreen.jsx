import BridgePage from './BridgePage'
import SwapPage from './SwapPage'

function SwapScreen(props) {
    return props.tab === 'between' ? <BridgePage {...props} /> : <SwapPage {...props} />
}

export default SwapScreen
