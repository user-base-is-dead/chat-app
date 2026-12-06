import pdfMake from 'pdfmake/build/pdfmake.js'
import fonts from 'pdfmake/build/vfs_fonts.js'
import statementLogo from '../../../assets/logo-white.png'

pdfMake.addVirtualFileSystem(fonts)

const ink = '#252824'
const muted = '#535C56'
const accent = '#A24C33'
const line = '#DDE2DE'
const shade = '#F3F5F3'
const margin = 42
const width = 511

async function logoForPrint() {
    const image = new Image()
    image.src = statementLogo
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 160
    canvas.height = 160
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png')
}

function rule() {
    return { canvas: [{ type: 'line', x1: 0, y1: 0, x2: width, y2: 0, lineWidth: 0.7, lineColor: line }] }
}

function labelValue(label, text) {
    return { stack: [{ text: label, style: 'label', margin: [0, 0, 0, 3] }, { text, bold: true, wordBreak: 'break-all' }] }
}

const summaryLayout = {
    hLineWidth: () => 0.65,
    vLineWidth: () => 0,
    hLineColor: () => line,
    fillColor: row => row === 0 || row % 2 === 0 ? shade : undefined,
    paddingLeft: () => 10,
    paddingRight: () => 10,
    paddingTop: () => 9,
    paddingBottom: () => 9,
}

const entryLayout = {
    hLineWidth: row => row === 0 || row === 1 ? 0.65 : 0,
    vLineWidth: () => 0,
    hLineColor: () => line,
    paddingLeft: () => 10,
    paddingRight: () => 10,
    paddingTop: () => 4,
    paddingBottom: () => 4,
}

export async function downloadHistoryPdf(walletName, period, totals, transactions, feesIncomplete = false) {
    const logo = await logoForPrint()
    const title = 'Wallet statement'
    const generated = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format()
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const report = pdfMake.createPdf({
        info: { title, author: 'Civenth', subject: 'Wallet transaction history' },
        pageSize: 'A4',
        pageMargins: [margin, 88, margin, 55],
        defaultStyle: { fontSize: 10, color: ink, lineHeight: 1.13 },
        styles: {
            label: { fontSize: 8.5, color: muted },
            section: { fontSize: 14, bold: true },
        },
        header: {
            margin: [margin, 24, margin, 0],
            stack: [
                {
                    columnGap: 10,
                    columns: [
                        { image: logo, fit: [31, 31], width: 31 },
                        { stack: [{ text: 'Civenth', fontSize: 17, bold: true }, { text: 'CRYPTO WALLET', style: 'label', characterSpacing: 0.8 }] },
                        { text: 'TRANSACTION HISTORY', alignment: 'right', color: muted, bold: true, fontSize: 9, characterSpacing: 0.7, margin: [0, 7, 0, 0] },
                    ],
                    margin: [0, 0, 0, 11],
                },
                rule(),
            ],
        },
        footer: (page, count) => ({
            margin: [margin, 8, margin, 0],
            stack: [
                rule(),
                { columns: [{ text: 'Civenth wallet statement' }, { text: `Page ${page} of ${count}`, alignment: 'right' }], color: muted, fontSize: 8.5, margin: [0, 9, 0, 0] },
            ],
        }),
        content: [
            { text: title, fontSize: 28, bold: true, margin: [0, 0, 0, 12] },
            {
                unbreakable: true,
                margin: [0, 0, 0, 23],
                layout: {
                    hLineWidth: () => 0.7,
                    vLineWidth: () => 0.7,
                    hLineColor: () => line,
                    vLineColor: () => line,
                    paddingLeft: () => 12,
                    paddingRight: () => 12,
                    paddingTop: () => 10,
                    paddingBottom: () => 10,
                },
                table: {
                    widths: ['*', '*'],
                    body: [
                        [labelValue('Wallet', walletName), labelValue('Statement period', period)],
                        [labelValue('Generated', generated), labelValue('Time zone', timezone)],
                    ],
                },
            },
            ...(totals.length ? [
                { text: 'Activity summary', style: 'section', margin: [0, 0, 0, 7] },
                {
                    layout: summaryLayout,
                    table: {
                        headerRows: 1,
                        keepWithHeaderRows: 1,
                        dontBreakRows: true,
                        widths: [125, '*', '*', '*'],
                        body: [
                            ['Network', 'Received', 'Sent', 'Confirmed fees'].map((text, index) => ({ text, bold: true, alignment: index ? 'right' : 'left' })),
                            ...totals.map(row => row.map((text, index) => ({ text, wordBreak: 'break-all', alignment: index ? 'right' : 'left' }))),
                        ],
                    },
                    margin: [0, 0, 0, 8],
                },
                { text: feesIncomplete ? 'Totals exclude fees that could not be verified. Swap price impact is separate.' : 'Fees include verified network charges and recorded service fees paid by this wallet.', style: 'label', margin: [0, 0, 0, 19] },
            ] : []),
            {
                columns: [
                    { text: 'Transactions', style: 'section' },
                    { text: `${transactions.length} ${transactions.length === 1 ? 'record' : 'records'}`, style: 'label', alignment: 'right', margin: [0, 3, 0, 0] },
                ],
                margin: [0, 0, 0, 8],
            },
            ...transactions.map(({ title, fields }, index) => ({
                unbreakable: true,
                margin: [0, 0, 0, 10],
                layout: entryLayout,
                table: {
                    widths: [119, '*'],
                    body: [
                        [
                            { text: `${index + 1}. ${title}`, colSpan: 2, bold: true, color: accent, fillColor: shade },
                            {},
                        ],
                        ...fields.map(([label, value]) => [
                            { text: label, color: muted },
                            { text: String(value ?? 'Unavailable'), wordBreak: 'break-all' },
                        ]),
                    ],
                },
            })),
            ...(!transactions.length ? [{ text: 'No recorded transactions in this period.', color: muted }] : []),
        ],
    })
    const filename = 'civenth-' + (walletName.replace(/[^\p{L}\p{N}-]+/gu, '-').replace(/^-+|-+$/g, '') || 'wallet') + '-statement.pdf'
    if (window.WalletHost?.saveHistoryPdf) {
        const data = await report.getBase64()
        if (!window.WalletHost.saveHistoryPdf(filename, data)) throw new Error('Could not open the Android file picker.')
    } else {
        await report.download(filename)
    }
}
