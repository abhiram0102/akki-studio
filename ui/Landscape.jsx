import React,{useEffect,useRef} from 'react'

// Draw the scene once at device resolution. Each ridge has a stable silhouette.
export default function Landscape(){
 const ref=useRef()
 useEffect(()=>{
  const canvas=ref.current
  const c=canvas.getContext('2d')
  const W=1500,H=650
  canvas.width=W*2;canvas.height=H*2
  c.scale(2,2)
  let seed=78475
  const r=()=>((seed=seed*16807%2147483647)/2147483647)
  const gradient=(y,z,colors)=>{
   const g=c.createLinearGradient(0,y,0,z)
   colors.forEach(([at,color])=>g.addColorStop(at,color))
   return g
  }
  const dot=(x,y,radius,color)=>{
   c.fillStyle=color;c.beginPath();c.arc(x,y,radius,0,Math.PI*2);c.fill()
  }
  const line=(pts,color,width=1,fill=false)=>{
   c.beginPath()
   for(const [x,y] of pts)c.lineTo(x,y)
   c.strokeStyle=c.fillStyle=color;c.lineWidth=width
   if(fill)c.fill();else c.stroke()
  }
  const wash=(x,y,radius,color)=>{
   const g=c.createRadialGradient(x,y,0,x,y,radius)
   g.addColorStop(0,color);g.addColorStop(1,'transparent')
   dot(x,y,radius,g)
  }
  c.fillStyle=gradient(0,450,[[0,'#101e38'],[.37,'#284563'],[.64,'#58748d'],[.84,'#da9f8a'],[1,'#ffc589']])
  c.fillRect(0,0,W,H)
  wash(1090,260,510,'#fca77d81')
  for(let i=0;i<490;i++)dot(r()*W,r()*317,r()**3*1.25+.2,'rgba(255,237,201,'+r()*.75+')')
  for(let i=0;i<120;i++){
   const x=r()*W,y=210+r()*190
   line([[x,y],[x+r()*190,y-r()*6],[x+180,y+1]],'#ffd8bd13',1,true)
  }
  c.save()
  c.translate(1105,258)
  c.scale(Math.min(1.24,Math.max(.7,canvas.clientHeight*W/(canvas.clientWidth*H))),1)
  c.translate(-1105,-258)
  wash(1105,258,180,'#ffd69085')
  dot(1105,258,92,gradient(160,357,[[0,'#fff3c6'],[1,'#ffb279']]))
  for(let i=0;i<45;i++){
   const y=180+r()*158,x=Math.sqrt(92**2-(y-258)**2)
   line([[1105-x,y],[1105+x,y]],'#e5977633',r()*1.8)
  }
  c.restore()
  function ridge(points,color,rough,trees=0){
   const path=[]
   function split(a,b,amp){
    if(b[0]-a[0]<2){path.push(a);return}
    const m=[(a[0]+b[0])/2,(a[1]+b[1])/2+amp*(r()-.5)]
    split(a,m,amp*.63);split(m,b,amp*.63)
   }
   points.slice(1).forEach((p,i)=>split(points[i],p,rough))
   path.push(points.at(-1))
   line([...path,[W,H],[0,H]],color,1,true)
   if(trees)for(const [x,y] of path){
    if(r()>.65)continue
    const h=trees*(.1+r()**3)
    line([[x,y+4],[x,y-h]],color,h*.016+.6)
    for(let j=0;j<15;j++){
     const t=j/15,w=h*(.01+t*.18)*(.3+r()*.7),v=y-h+h*t
     line([[x-w,v+h*.15],[x,v-2],[x+w*r(),v+h*.15],[x,v+h*.09]],color,1,true)
    }
   }
   return path
  }
  ridge([[0,225],[604,285],[715,243],[810,302],[915,246],[962,269],[1000,256],[1102,334],[1220,262],[1280,288],[1500,188]],'#b68883',30)
  ridge([[0,164],[475,198],[685,274],[802,210],[863,260],[906,271],[990,348],[1070,375],[1178,313],[1250,339],[1380,250],[1500,291]],'#786e80',35)
  const peak=ridge([[0,163],[570,252],[695,303],[802,339],[871,307],[957,368],[988,361],[1090,401],[1202,347],[1241,305],[1304,272],[1350,220],[1390,246],[1500,306]],'#424f6b',22)
  for(const [x,y] of peak)if(x>1180&&r()>.33){
   const d=r()*(x>1280?70:28)
   line([[x,y],[x-d*.84,y+d],[x+4,y+2]],'#ffd3b220',1,true)
  }
  ridge([[0,196],[616,260],[784,334],[878,358],[984,405],[1100,423],[1250,382],[1340,315],[1500,302]],'#263e58',15,11)
  c.fillStyle=gradient(420,H,[[0,'#e4ad93'],[.12,'#9a8990'],[.33,'#4c647b'],[1,'#14283c']])
  c.fillRect(0,421,W,230)
  for(let i=0;i<1900;i++){
   const y=422+r()**2*230,x=r()*W
   line([[x,y],[x+6+r()*78,y]],r()>.6?'#ffcaaa26':'#0a233b24',r()*1.6)
  }
  for(let i=0;i<190;i++){
   const dy=r()**2*167,x=1100+(r()-.5)*(dy+44)
   line([[x,422+dy],[x+r()*31,422+dy]],'#ffcc9870',r()*1.7)
  }
  ridge([[0,202],[620,298],[713,337],[837,399],[933,424],[1052,447],[1060,658],[1500,658]],'#182e46',9,25)
  // Reflected western shore.
  c.fillStyle=gradient(446,H,[[0,'#888091'],[.4,'#394f6c'],[1,'#112337']])
  c.fillRect(0,447,1060,204)
  for(let i=0;i<160;i++){
   const x=790+r()*270,y=446+r()*50
   line([[x,y],[x+r()*40,y]],'#ffcaaa26',.7)
  }
  ridge([[0,690],[1000,690],[1010,495],[1210,461],[1260,444],[1370,385],[1500,322]],'#10273b',9,32)
  ridge([[0,190],[452,293],[705,406],[812,457],[1000,501],[1140,550],[1500,654]],'#0c1e31',12,46)
  ridge([[0,690],[1010,643],[1170,589],[1290,532],[1380,476],[1500,454]],'#091928',16,88)
  ridge([[0,301],[450,381],[715,489],[924,577],[1260,640],[1500,680]],'#081727',13,110)
  for(const [x,y,w] of [[940,206,10],[905,184,14],[883,212,7],[970,217,6]]){
   line([[x-w,y-4],[x-3,y-2],[x,y+1],[x+3,y-3],[x+w,y-6],[x+4,y-1],[x,y+3]],'#243043',1,true)
  }
  const nodes=[[725,221],[816,128],[903,152],[982,89],[1086,113],[1200,69],[1294,146],[1430,102]]
  line(nodes,'#ffedc57a',1)
  line([nodes[2],[1000,174],nodes[4]],'#ffedc54f',1)
  nodes.concat([[1000,174]]).forEach(([x,y],i)=>{
   wash(x,y,16,'#ffcf8170');dot(x,y,i%3?2.2:3.4,'#fff0be')
   if(i%3===0){c.beginPath();c.arc(x,y,8,0,Math.PI*2);c.strokeStyle='#ffdc9399';c.stroke()}
  })
  const fade=c.createLinearGradient(0,0,1150,0)
  ;[[0,'#081625'],[.34,'#081625fa'],[.56,'#081625d9'],[.83,'#08162525'],[1,'#08162500']].forEach(([p,v])=>fade.addColorStop(p,v))
  c.fillStyle=fade;c.fillRect(0,0,W,H)
  const grain=c.createImageData(480,480)
  for(let i=0;i<grain.data.length;i+=4){
   const v=r()>.5?255:0
   grain.data.set([v,v,v,Math.floor(r()*13)],i)
  }
  const tile=document.createElement('canvas')
  tile.width=tile.height=480;tile.getContext('2d').putImageData(grain,0,0)
  c.fillStyle=c.createPattern(tile,'repeat');c.fillRect(0,0,W,H)
 },[])
 return <canvas ref={ref} className="landscape" aria-hidden="true"/>
}
