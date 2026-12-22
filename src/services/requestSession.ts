/** Invalidate private responses even when a transport ignores cancellation. */
export class RequestSession {
  private generation=0;
  private controllers=new Set<AbortController>();
  invalidate() {
    this.generation++;
    for(const controller of this.controllers)controller.abort();
    this.controllers.clear();
  }
  begin() {
    const generation=this.generation,controller=new AbortController();let disposed=false;
    this.controllers.add(controller);
    return {
      signal:controller.signal,
      isCurrent:()=>!disposed&&generation===this.generation&&!controller.signal.aborted,
      dispose:()=>{disposed=true;this.controllers.delete(controller);},
    };
  }
}
