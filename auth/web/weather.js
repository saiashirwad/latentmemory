// Small independent events in the empty space between the path and the sky.
export function weather(canvas, name) {
  const ctx = canvas.getContext('2d')
  let seed = 951
  const rand = () => (seed = seed*16807%2147483647)/2147483647
  const motes = Array.from({length:44},()=>({
    x:rand()*1536, y:rand()*1000, speed: .6+rand(), size:.3+rand(), phase:rand()*6.28,
  }))
  return t=>{
    ctx.clearRect(0,0,1536,1024)
    if (name==='pond') {
      // Glints stay within the distant water, behind passing trunks.
      for (const p of motes) {
        const x=402+p.x*.63+Math.sin(t*.6+p.phase)*7
        const y=519+p.y*.055
        ctx.globalAlpha=.38*(.5+.5*Math.sin(t*p.speed+p.phase))**3
        ctx.fillStyle='#fff3c8'
        ctx.fillRect(x,y,4+p.size*6,1)
      }
    } else if (name==='blossom') {
      for (const p of motes) {
        const y=(p.y+t*p.speed*37)%1060
        const x=p.x*.62+y*.57+Math.cos(t*1.15+p.phase)*28
        ctx.save()
        ctx.translate(x,y)
        ctx.rotate(p.phase+Math.sin(t*1.45+p.phase)*1.3)
        ctx.scale(p.size,p.size*Math.cos(t*1.4+p.phase))
        ctx.globalAlpha=.78
        ctx.fillStyle='#ffc6d5'
        ctx.beginPath()
        ctx.moveTo(-6,-1)
        ctx.bezierCurveTo(-5,-6,4,-3,7,0)
        ctx.bezierCurveTo(2,4,-4,5,-6,2)
        ctx.lineTo(-4,.5)
        ctx.fill()
        ctx.restore()
      }
    } else if (name==='heather') {
      for(const p of motes) {
        const x=p.x+Math.sin(t*.55+p.phase)*22
        const y=615+p.y*.32+Math.cos(t*.7+p.x)*13
        const light=(.5+.5*Math.sin(t*p.speed+p.phase))**4
        ctx.save()
        ctx.fillStyle='#ffdc93'
        ctx.shadowBlur=9
        ctx.shadowColor='#ffac45'
        ctx.globalAlpha=light
        ctx.beginPath()
        ctx.arc(x,y,p.size*2.1,0,7)
        ctx.fill()
        ctx.restore()
      }
    } else {
      const summer = name==='common'
      ctx.strokeStyle=summer?'#3e4f59a3':'#642f33c9'
      for(let i=0;i<(summer?3:6);i++){
        const x=1650-((t*29+i*37+738)%1880)
        const y=(summer?193:294)+i*9+Math.sin(i*2)*29+10*Math.sin(t*.54+i*.2)
        const dy=4.2 * Math.sin(t*5.9+i) - 1.4
        ctx.lineWidth=1.9-i*.13
        ctx.beginPath()
        ctx.moveTo(x-7,y+dy)
        ctx.quadraticCurveTo(x-3,y-2,x,y)
        ctx.quadraticCurveTo(x+3,y-2,x+7,y+dy)
        ctx.stroke()
      }
    }
  }
}
