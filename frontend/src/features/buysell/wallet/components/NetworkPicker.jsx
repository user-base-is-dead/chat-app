import ChoicePicker from './ChoicePicker'
import { NetworkLogo } from './CoinLogo'

export default function NetworkPicker({ networks, chosen, onChoose, hintOf, open }) {
    const options = networks.map((network) => ({
        value: network.chainId,
        label: network.name,
        search: network.native,
        icon: <NetworkLogo network={network} size={24} />,
        hint: hintOf?.(network),
    }))
    return <ChoicePicker options={options} chosen={chosen} onChoose={onChoose} label="Network" open={open} />
}
