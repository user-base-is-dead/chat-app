function copyWithField(text) {
    const field = document.createElement('textarea')
    field.value = text
    field.style.position = 'fixed'
    field.style.opacity = '0'
    document.body.append(field)
    field.select()
    const copied = document.execCommand('copy')
    field.remove()
    return copied
}

export async function copyText(text) {
    if (!navigator.clipboard) return copyWithField(text)
    try {
        await navigator.clipboard.writeText(text)
        return true
    } catch {
        return copyWithField(text)
    }
}
