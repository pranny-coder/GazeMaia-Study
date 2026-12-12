// Screen coordinates are normalized relative to the board. Never clamp off-board gaze.
export function square(x,y,side='w'){
  if(!(x>=0 && y>=0 && x<1 && y<1)) return null
  const file=Math.floor(x*8), row=Math.floor(y*8)
  return 'abcdefgh'[side==='w'?file:7-file]+(side==='w'?8-row:1+row)
}
export function eyeFeatures(points,aspect){
  if(!points || points.length<478) return null
  const xy=i=>[points[i].x*aspect,points[i].y]
  const delta=(i,j)=>xy(i).map((x,k)=>x-xy(j)[k])
  const dist=(i,j)=>Math.hypot(...delta(i,j))
  const eye=(a,b,top,bottom,iris)=>{
    const w=dist(a,b),[dx,dy]=delta(a,b)
    if(w<.018 || dist(top,bottom)<.12*w) return null
    const [x,y]=delta(iris,b)
    return [(dx*x+dy*y)/(w*w)-.5,(dx*y-dy*x)/(w*w)]
  }
  const l=eye(133,33,159,145,468), r=eye(263,362,386,374,473)
  if(!l||!r)return null
  const w=dist(263,33)
  const v=[(l[0]+r[0])/2,(l[1]+r[1])/2,...xy(1),w,
    ...delta(1,33).map(n=>n/w),delta(263,33)[1]/w]
  return v.every(Number.isFinite)?v:null
}
export function median(a){
  const s=[...a].sort((x,y)=>x-y)
  return (s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2
}
export const center=rows=>rows[0].map((_,i)=>median(rows.map(r=>r[i])))
export function fit(rows){
  // Ridge regression with stronger regularization on nuisance head-pose terms.
  const mean=rows[0].v.map((_,j)=>rows.reduce((a,r)=>a+r.v[j],0)/rows.length)
  const scale=mean.map((m,j)=>Math.max(.003,Math.sqrt(rows.reduce((a,r)=>a+(r.v[j]-m)**2,0)/rows.length)))
  const norm=v=>[1,...v.map((x,j)=>(x-mean[j])/scale[j])]
  const X=rows.map(r=>norm(r.v)), n=X[0].length
  const A=Array.from({length:n},(_,j)=>Array.from({length:n+2},(_,k)=>
    X.reduce((sum,x,i)=>sum+x[j]*(k<n?x[k]:rows[i].target[k-n]),0)+(j===k?(j===0?0:j<3?.35:5):0)))
  for(let j=0;j<n;j++){
    const pivot=A[j][j]
    A[j]=A[j].map(v=>v/pivot)
    for(let i=0;i<n;i++)if(i!==j){
      const mult=A[i][j]
      A[i]=A[i].map((v,k)=>v-mult*A[j][k])
    }
  }
  return v=>[0,1].map(k=>norm(v).reduce((a,x,i)=>a+x*A[i][n+k],0))
}
export const targets=[.08,.36,.64,.92].flatMap((y,i)=>(i%2?[.92,.64,.36,.08]:[.08,.36,.64,.92]).map(x=>[x,y]))
export const checks=[[.5,.5],[.2,.2],[.8,.8],[.8,.2],[.2,.8]]
export function quality(errors){
  const med=median(errors)
  return {medianSquares:med,maxSquares:Math.max(...errors),pass:errors.length===5&&med<=1.5&&Math.max(...errors)<=3}
}
export function usable(turn,margin=250){
  return turn.samples.filter(s=>s.t>=turn.start && s.ready<=turn.firstAction-margin && s.square)
}
