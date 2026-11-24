const check = "typeof require === 'function' && typeof module"

export function walletProto() {
  return {
    name: 'wallet-proto',
    apply: 'build',
    transform(code, id) {
      if (!id.split('?')[0].endsWith('/core_proto.js')) return null
      if (!code.includes(check)) throw new Error('core_proto.js changed, check the wallet signing bundle')
      return { code: code.replace(check, 'typeof module'), map: null }
    },
  }
}
