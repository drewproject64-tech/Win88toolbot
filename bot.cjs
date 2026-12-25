const { createServer } = require('node:http')
const { setTimeout: sleep } = require('node:timers/promises')

const name = 'Win88'
const username = 'Win88toolbot'
const short_description = 'Count words and characters, clean up spacing and remove duplicate lines in Telegram.'
const description = 'Win88 helps you edit text in this chat. Choose a tool and paste your text to get a word and character count, tidy spacing or keep only the first copy of each line.'
const labels = ['Word count', 'Clean spaces', 'Remove duplicates']
const prompts = [
  'Send text to count words, characters including spaces, and lines.',
  'Send text to trim each line and turn repeated spaces or tabs into one space.',
  'Send a list, one item per line. I’ll keep the first copy of each exact line. Capitalization matters.'
]
const commands = ['start','help','count','clean','unique','cancel'].map((command,i) =>
  ({command, description: ['Show tools','How to use Win88',...labels,'Clear tool selection'][i]}))
const keyboard = {keyboard: [labels.slice(0,2), labels.slice(2)], resize_keyboard:true, is_persistent:true}
const selections = new Map()

function reply(id, text='') {
  const cmd = text.startsWith('/') ? text.split(/[\s@]/)[0].slice(1).toLowerCase() : ''
  const index = cmd ? commands.findIndex(c => c.command === cmd)-2 : labels.indexOf(text)
  if (index >= 0 && index < 3) {
    selections.delete(id)
    selections.set(id,index)
    if (selections.size > 10000) selections.delete(selections.keys().next().value)
    return prompts[index]
  }
  if (text.startsWith('/')) {
    selections.delete(id)
    if (cmd === 'start') return 'Welcome to Win88! '+description
    if (cmd === 'cancel') return 'Selection cleared. Choose another tool below.'
    return 'Choose /count, /clean or /unique, then send your text in a separate message. Your tool stays active until you switch or use /cancel.'
  }
  if (!text.trim()) return 'Please send a text message.'
  const lines = text.split('\n')
  switch (selections.get(id)) {
    case 0:
      return 'Words: '+text.trim().split(/\s+/).length+'\nCharacters: '+Array.from(text).length+'\nLines: '+lines.length
    case 1:
      return lines.map(line => line.trim().replace(/[ \t]+/g,' ')).join('\n')
    case 2:
      return [...new Set(lines)].join('\n')
    default:
      return 'Choose a tool below, then send your text. Use /help for instructions.'
  }
}

async function api(method, data={}) {
  const response = await fetch('https://api.telegram.org/bot'+process.env.BOT_TOKEN+'/'+method,{
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data),
    signal:AbortSignal.timeout(45000)
  })
  const body = await response.json()
  if (!body.ok) {
    const error = new Error(method+' failed '+body.error_code)
    error.code = body.error_code
    error.delay = body.parameters?.retry_after
    throw error
  }
  return body.result
}

async function main() {
  if (!process.env.BOT_TOKEN) throw Error('Set BOT_TOKEN')
  const me = await api('getMe')
  if (me.username.toLowerCase() !== username.toLowerCase()) throw Error('Wrong bot token for Win88')
  if ((await api('getWebhookInfo')).url) throw Error('Existing webhook detected. Disable it before polling.')
  for (const [field,value] of Object.entries({Name:{name},ShortDescription:{short_description},Description:{description},Commands:{commands}})) {
    try {
      const current = await api('getMy'+field)
      if (JSON.stringify(current) !== JSON.stringify(value.commands ?? value)) await api('setMy'+field,value)
    } catch (e) {
      console.warn('Check profile field',field,e.code,'retry after',e.delay)
    }
  }
  let offset = 0, lastPoll = Date.now()
  if (process.env.PORT) createServer((req,res)=>{
    res.writeHead(Date.now()-lastPoll < 90000 ? 200 : 503).end()
  }).listen(Number(process.env.PORT),'0.0.0.0')
  console.log('Win88 polling')
  while (true) {
    try {
      const updates = await api('getUpdates',{offset,timeout:30,allowed_updates:['message']})
      lastPoll = Date.now()
      for (const update of updates) {
        const m = update.message
        if (m?.chat.type === 'private') {
          const text = reply(m.chat.id,m.text)
          try {
            await api('sendMessage',{chat_id:m.chat.id,text,reply_markup:keyboard,link_preview_options:{is_disabled:true}})
          } catch (e) {
            if (![400,403].includes(e.code)) throw e
            console.warn('Message unavailable',e.code)
          }
        }
        offset = update.update_id+1
      }
    } catch (e) {
      console.warn('Polling error',e.code)
      await sleep(1000*(e.delay || 5))
    }
  }
}
module.exports = {reply,keyboard}
if (require.main === module) main().catch(e=>{console.error('Startup failed', e.message); process.exit(1)})
