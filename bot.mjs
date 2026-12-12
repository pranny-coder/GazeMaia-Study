import {Chess} from './chess.mjs'
const value={p:100,n:320,b:330,r:500,q:900,k:0}
function merit(m){
  const x='abcdefgh'.indexOf(m.to[0]), y=Number(m.to[1])-1
  return (value[m.captured]||0)+(value[m.promotion]||0)+(m.san.includes('#')?100000:m.san.includes('+')?35:0)+
    (m.san.startsWith('O-')?60:0)-4*(Math.abs(x-3.5)+Math.abs(y-3.5))
}
export function reply(fen){
  const b=new Chess(fen)
  let best=-Infinity,result
  for(const m of b.moves({verbose:true})){
    b.move(m)
    const risk=Math.max(0,...b.moves({verbose:true}).map(merit))
    const score=merit(m)-risk+Math.random()*16
    b.undo()
    if(score>best){best=score;result=m.lan}
  }
  return result
}
if(typeof self!=='undefined' && typeof document==='undefined')self.onmessage=e=>self.postMessage(reply(e.data))
