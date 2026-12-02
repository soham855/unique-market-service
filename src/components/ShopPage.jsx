import React,{useEffect,useMemo,useState} from 'react'
import './ShopPage.css'

const PHONE='7350060071'
const SOURCE='https://foxin.in/collections/keyboards'
const products=[
 {id:'endeavour',name:'Endeavour Keyboard Mouse Combo',kind:'Gaming combo',price:899,reference:999,available:true,art:'art-endeavour',details:['104 backlit keys','RGB lighting','7-button mouse · up to 3600 DPI'],tag:'RGB COMBO'},
 {id:'thunder',name:'Thunder Keyboard Mouse Combo',kind:'Gaming combo',price:890,reference:990,available:true,art:'art-thunder',details:['104 keys with phone holder','RGB lighting','6-button mouse · up to 3600 DPI'],tag:'PHONE HOLDER'},
 {id:'keylite',name:'Keylite Wired USB Keyboard',kind:'Office keyboard',price:260,reference:360,available:false,art:'art-keylite',details:['104 keys','Multimedia controls','Rupee key (₹)'],tag:'OFFICE READY'},
 {id:'keysoft',name:'Keysoft Wired USB Keyboard',kind:'Office keyboard',price:260,reference:360,available:true,art:'art-keysoft',details:['104 keys','Multimedia controls','Rupee key (₹)'],tag:'OFFICE READY'}
]
const rows=[
 ['Esc','1','2','3','4','5','6','7','8','9','0','-','=','⌫'],
 ['Tab','Q','W','E','R','T','Y','U','I','O','P','[',']','↵'],
 ['Caps','A','S','D','F','G','H','J','K','L',';','\'','↵'],
 ['⇧','Z','X','C','V','B','N','M',',','.','/','⇧'],
 ['Ctrl','Fn','⌘','Alt','SPACE','Alt','⌘','☰','Ctrl']
]
const money=value=>'₹'+value.toLocaleString('en-IN')
function KeyboardArt({product}){
 return <div className={'shop-art '+product.art} aria-hidden='true'>
  <div className='art-label'><span>FOXIN</span><span>{product.tag}</span></div>
  <div className='keyboard-stage'><div className='keyboard-body'>{rows.map((row,i)=><div className={'key-row key-row-'+i} key={i}>{row.map((key,j)=><i className={key==='SPACE'?'key-space':''} key={j}>{key==='SPACE'?'':key}</i>)}</div>)}</div>{product.id.includes('combo')||product.id==='endeavour'||product.id==='thunder'?<div className='mouse-art'><span></span><i></i></div>:null}</div>
  <div className='art-caption'><span>WIRED USB</span><span>WORK · GAME · CREATE</span></div>
 </div>
}
export default function ShopPage(){
 const [cart,setCart]=useState({})
 const [activeFilter,setActiveFilter]=useState('All keyboards')
 const [notice,setNotice]=useState('')
 useEffect(()=>{
  document.title='Shop Keyboards & IT Accessories | Unique Market'
  const setMeta=(name,content)=>{let m=document.querySelector('meta[name="'+name+'"]');if(!m){m=document.createElement('meta');m.name=name;document.head.appendChild(m)}m.content=content}
  setMeta('description','Shop Foxin keyboards and keyboard mouse combos from Unique Market in Ichalkaranji. Clear prices, quick order requests and local support.')
  let canonical=document.querySelector('link[rel="canonical"]');if(!canonical){canonical=document.createElement('link');canonical.rel='canonical';document.head.appendChild(canonical)}canonical.href='https://www.salesuniquemarket.com/shop'
  let og=document.querySelector('meta[property="og:url"]');if(og)og.content=canonical.href
 },[])
 const items=useMemo(()=>products.filter(p=>activeFilter==='All keyboards'||p.kind===activeFilter),[activeFilter])
 const cartItems=products.filter(p=>cart[p.id])
 const quantity=cartItems.reduce((sum,p)=>sum+cart[p.id],0)
 const total=cartItems.reduce((sum,p)=>sum+p.price*cart[p.id],0)
 const changeQty=(id,delta)=>setCart(current=>{const next={...current};const value=(next[id]||0)+delta;if(value<=0)delete next[id];else next[id]=value;return next})
 const sendRequest=()=>{
  if(!cartItems.length)return
  const lines=cartItems.map(p=>'- '+p.name+' × '+cart[p.id]+' = '+money(p.price*cart[p.id])).join('\n')
  const message='Hello Unique Market, I want to order these keyboard products:\n\n'+lines+'\n\nTotal shown: '+money(total)+'\nPlease confirm stock, delivery and payment details.'
  window.location.href='https://wa.me/91'+PHONE+'?text='+encodeURIComponent(message)
 }
 const checkAvailability=(product)=>{const message='Hello Unique Market, please check availability and today’s price for '+product.name+'. The page shows '+money(product.price)+'.';window.location.href='https://wa.me/91'+PHONE+'?text='+encodeURIComponent(message)}
 return <main className='shop-page'>
  <div className='shop-topline'><span>UNIQUE MARKET <b>ONLINE SHOP</b></span><span>LOCAL SUPPORT · ICHALKARANJI</span></div>
  <header className='shop-nav'><a className='shop-brand' href='/'><span className='shop-mark'>U</span><span>UNIQUE MARKET<small>CCTV · SECURITY · IT</small></span></a><nav aria-label='Main navigation'><a href='/'>Home</a><a className='active' href='/shop'>Shop</a><a href='/#services'>Services</a><a href='/#contact'>Contact</a></nav><button className='cart-jump' type='button' onClick={()=>document.getElementById('order-box')?.scrollIntoView({behavior:'smooth'})}>Bag <span>{quantity}</span></button></header>
  <section className='shop-hero'>
   <div className='shop-hero-copy'><div className='shop-eyebrow'><i></i> Computer accessories · Foxin</div><h1>Better keys.<br/><em>Better everyday work.</em></h1><p>Pick a keyboard for your setup. Order requests go straight to Unique Market on WhatsApp, and we confirm stock and delivery before payment.</p><div className='shop-hero-actions'><a className='shop-primary' href='#keyboard-collection'>Explore keyboards <span>↓</span></a><a className='shop-secondary' href='/#contact'>Need help choosing?</a></div><div className='shop-proof'><span>✓ Clear prices</span><span>✓ Ichalkaranji support</span><span>✓ Order help on WhatsApp</span></div></div>
   <div className='hero-product-art'><div className='hero-orbit'></div><KeyboardArt product={products[0]}/><div className='hero-price-note'><span>SHOP ONLINE</span><b>Foxin keyboard collection</b><small>Work, study and gaming</small></div></div>
  </section>
  <section className='shop-benefits' aria-label='Shopping information'><div><span className='benefit-icon'>01</span><span><b>₹100 less</b><small>Than Foxin’s listed collection prices</small></span></div><div><span className='benefit-icon'>02</span><span><b>Local help</b><small>Talk to Unique Market before ordering</small></span></div><div><span className='benefit-icon'>03</span><span><b>Stock checked</b><small>We confirm availability before payment</small></span></div></section>
  <section className='catalog-section' id='keyboard-collection'>
   <div className='catalog-heading'><div><div className='shop-eyebrow'><i></i> The keyboard collection</div><h2>Find your everyday keyboard.</h2><p>Foxin keyboard and keyboard mouse combos, with prices set ₹100 below the collection prices we checked.</p></div><a className='source-link' href={SOURCE} target='_blank' rel='noreferrer'>View Foxin collection ↗</a></div>
   <div className='catalog-tools'><div className='filter-pills' role='group' aria-label='Filter keyboard products'>{['All keyboards','Gaming combo','Office keyboard'].map(filter=><button key={filter} type='button' className={activeFilter===filter?'selected':''} onClick={()=>setActiveFilter(filter)}>{filter}</button>)}</div><span className='product-count'>{items.length} products</span></div>
   <div className='catalog-layout'><div className='product-grid'>{items.map((product,index)=><article className='product-card' key={product.id}><div className='card-art-wrap'><KeyboardArt product={product}/><span className='card-index'>0{index+1}</span>{!product.available&&<span className='availability-badge'>CHECK AVAILABILITY</span>}</div><div className='product-copy'><div className='product-type'>{product.kind} <span>• Foxin</span></div><h3>{product.name}</h3><ul>{product.details.map(detail=><li key={detail}>{detail}</li>)}</ul><div className='product-pricing'><div><strong>{money(product.price)}</strong><del>{money(product.reference)}</del></div><span className='saving'>SAVE ₹100</span></div><p className='price-note'>₹100 below Foxin’s collection listing</p>{product.available?<button className='add-button' type='button' onClick={()=>{changeQty(product.id,1);setNotice(product.name+' added to your bag')}}><span>＋</span> Add to bag</button>:<button className='stock-button' type='button' onClick={()=>checkAvailability(product)}>Ask about availability</button>}</div></article>)}</div>
    <aside className='order-panel' id='order-box'><div className='order-panel-head'><div><span className='shop-eyebrow'><i></i> Your bag</span><h3>Order summary</h3></div><span className='bag-count'>{quantity}</span></div>{cartItems.length?<div className='bag-items'>{cartItems.map(product=><div className='bag-item' key={product.id}><div><b>{product.name}</b><small>{money(product.price)} each</small><div className='qty-control'><button type='button' aria-label={'Remove one '+product.name} onClick={()=>changeQty(product.id,-1)}>−</button><span>{cart[product.id]}</span><button type='button' aria-label={'Add one '+product.name} onClick={()=>changeQty(product.id,1)}>＋</button></div></div><strong>{money(product.price*cart[product.id])}</strong></div>)}</div>:<div className='empty-bag'><span className='bag-outline'>⌑</span><b>Your bag is ready.</b><p>Add a keyboard to see your order summary here.</p></div>}<div className='order-total'><span>Estimated total</span><b>{money(total)}</b></div><button className='order-button' type='button' disabled={!cartItems.length} onClick={sendRequest}>Send order request on WhatsApp <span>↗</span></button><p className='order-caption'>No payment is collected on this page. We’ll confirm availability, delivery and payment details with you first.</p></aside>
   </div>
   <div className='price-source-note'>Prices checked 2 Dec 2026 against the <a href={SOURCE} target='_blank' rel='noreferrer'>Foxin keyboard collection</a>. Foxin currently marks Keylite as sold out; ask us to check local availability. Prices and availability can change.</div>
  </section>
  <section className='shop-help'><div><div className='shop-eyebrow'><i></i> Need another product?</div><h2>Looking for CCTV or computer equipment?</h2><p>Unique Market also helps with CCTV cameras, DVR/NVR systems, storage, networking and computer accessories. Ask us for today’s options.</p></div><div className='shop-help-actions'><a href='https://wa.me/917350060071?text=Hello%20Unique%20Market%2C%20please%20share%20your%20CCTV%20and%20IT%20product%20options.'>Ask on WhatsApp ↗</a><a href='/'>Visit Unique Market home</a></div></section>
  <footer className='shop-footer'><a className='shop-brand' href='/'><span className='shop-mark'>U</span><span>UNIQUE MARKET<small>CCTV · SECURITY · IT</small></span></a><div><a href='/'>Home</a><a href='/#services'>Services</a><a href='/#contact'>Contact</a></div><p>Station Road, Hotel Rajdoot · Ichalkaranji, Maharashtra</p></footer>
 </main>
}
