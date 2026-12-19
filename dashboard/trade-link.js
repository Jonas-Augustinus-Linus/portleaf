import {ui,t,esc,icon} from './widgets.js'

// The demo has no wallet code in this path. A new page discards the
// estimate and requires a fresh quote, an explicit connection and review.
export function tradeLink(fragment='',style='main'){
  if(!ui.preview||ui.key!=='main')return ''
  return '<a class="'+style+' wide tradeLink" href="/trade?lang='+ui.lang+esc(fragment)+'">'+
    t('mainSwap')+' · Adena '+icon('right')+'</a>'
}
