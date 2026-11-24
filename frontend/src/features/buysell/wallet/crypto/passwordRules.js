const MIN_LENGTH = 10
const MIN_DIFFERENT = 5

export function passwordRules(password, repeat) {
    const different = new Set(password).size
    return [
        {
            id: 'length',
            label: `At least ${MIN_LENGTH} characters`,
            count: `${Math.min(password.length, MIN_LENGTH)}/${MIN_LENGTH}`,
            met: password.length >= MIN_LENGTH,
        },
        {
            id: 'letter',
            label: 'At least 1 letter or symbol, not only numbers',
            met: /[^0-9]/.test(password),
        },
        {
            id: 'different',
            label: `At least ${MIN_DIFFERENT} different characters`,
            count: `${Math.min(different, MIN_DIFFERENT)}/${MIN_DIFFERENT}`,
            met: different >= MIN_DIFFERENT,
        },
        {
            id: 'match',
            label: 'Both passwords match',
            met: password !== '' && password === repeat,
        },
    ]
}
