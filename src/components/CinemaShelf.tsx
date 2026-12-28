import React,{useEffect,useRef,useState} from 'react';
import {ArrowUp,ArrowDown,ChevronLeft,ChevronRight,SlidersHorizontal,X} from 'lucide-react';

export function CinemaShelf({name,heading,children}:{name:string;heading:React.ReactNode;children:React.ReactNode}){
  const rail=useRef<HTMLDivElement>(null);
  const [limits,setLimits]=useState([true,true]);
  useEffect(()=>{
    const el=rail.current!;
    const measure=()=>{
      const start=el.scrollLeft<2,end=el.scrollWidth-el.clientWidth-el.scrollLeft<2;
      setLimits(old=>old[0]===start && old[1]===end?old:[start,end]);
    };
    const observer=new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener('scroll',measure);
    measure();
    return ()=>{observer.disconnect();el.removeEventListener('scroll',measure)};
  },[children]);
  const turn=(direction:number)=>{
    const el=rail.current!;
    const first=el.firstElementChild as HTMLElement|null;
    if(!first)return;
    const pitch=first.offsetWidth+(parseFloat(getComputedStyle(el).columnGap)||0);
    if(pitch)el.scrollBy({left:direction*pitch*Math.max(1,Math.floor(el.clientWidth/pitch))});
  };
  return <>
    <div className="shelf-top">{heading}
      <div className="rail-actions">
        {!(limits[0]&&limits[1]) && <>
          <button aria-label={name+'上一页'} disabled={limits[0]} onClick={()=>turn(-1)}><ChevronLeft size={18}/></button>
          <button aria-label={name+'下一页'} disabled={limits[1]} onClick={()=>turn(1)}><ChevronRight size={18}/></button>
        </>}
      </div>
    </div>
    <div className="film-rail" ref={rail} aria-label={name}>{children}</div>
  </>;
}

export function ShelfOptions({order,reorder,hidden,hide}:{order:string[];reorder:(v:string[])=>void;hidden:string[];hide:(v:string[])=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const move=(at:number,step:number)=>{
    const next=[...order];
    next.splice(at+step,0,...next.splice(at,1));
    reorder(next);
    localStorage.setItem('prism-shelves',next.join('|'));
  };
  return <>
    <button className="edit-shelves" onClick={()=>dialog.current?.showModal()}><SlidersHorizontal size={15}/>自定义首页</button>
    <dialog ref={dialog} className="shelf-dialog" aria-labelledby="shelf-heading">
      <header><h2 id="shelf-heading">首页栏目</h2><button aria-label="关闭" onClick={()=>dialog.current?.close()}><X size={18}/></button></header>
      <p>勾选要显示的栏目，使用箭头调整顺序。没有内容的栏目会自动隐藏。</p>
      {order.map((name,i)=><div key={name}>
        <label><input type="checkbox" checked={!hidden.includes(name)} onChange={e=>{
          const next=e.currentTarget.checked?hidden.filter(x=>x!==name):[...hidden,name];
          hide(next);
          localStorage.setItem('prism-hidden-shelves',next.join('|'));
        }}/>{name}</label>
        <button aria-label={'上移'+name} disabled={!i} onClick={()=>move(i,-1)}><ArrowUp size={16}/></button>
        <button aria-label={'下移'+name} disabled={i===order.length-1} onClick={()=>move(i,1)}><ArrowDown size={16}/></button>
      </div>)}
      <button className="shelf-done" onClick={()=>dialog.current?.close()}>完成</button>
    </dialog>
  </>;
}
