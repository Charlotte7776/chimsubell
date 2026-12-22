import React, { useId, useRef, type ReactNode } from 'react';

/** One visible panel, with arrow/Home/End keyboard navigation. */
export function ContentTabs({label,items,value,onChange}:{label:string;items:{id:string;label:string;icon?:ReactNode;content:ReactNode}[];value:string;onChange:(id:string)=>void}) {
  const uid=useId(),refs=useRef<(HTMLButtonElement|null)[]>([]);
  return <div className="content-tabs">
    <div role="tablist" aria-label={label} className="content-tablist">{items.map((item,index)=><button key={item.id} ref={el=>{refs.current[index]=el;}} id={`${uid}-${item.id}-tab`} type="button" role="tab" aria-selected={value===item.id} aria-controls={`${uid}-${item.id}-panel`} tabIndex={value===item.id?0:-1} onClick={()=>onChange(item.id)} onKeyDown={event=>{
      let next=index;
      if(event.key==='ArrowRight')next=(index+1)%items.length;
      else if(event.key==='ArrowLeft')next=(index+items.length-1)%items.length;
      else if(event.key==='Home')next=0;
      else if(event.key==='End')next=items.length-1;
      else return;
      event.preventDefault();onChange(items[next].id);refs.current[next]?.focus();
    }}>{item.icon}<span>{item.label}</span></button>)}</div>
    {items.map(item=><section key={item.id} id={`${uid}-${item.id}-panel`} role="tabpanel" aria-labelledby={`${uid}-${item.id}-tab`} tabIndex={0} hidden={value!==item.id} className="content-tabpanel">{item.content}</section>)}
  </div>;
}
