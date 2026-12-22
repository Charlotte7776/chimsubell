/** A one-request consent ticket. Approval is never persisted or reused. */
export class LocationConsent {
  private generation=0;
  private pending:((approved:boolean)=>void)|null=null;
  request() {
    this.cancel();
    const generation=this.generation;
    const result=new Promise<boolean>(resolve=>{this.pending=resolve;});
    return {result,isCurrent:()=>generation===this.generation};
  }
  approve() {const resolve=this.pending;this.pending=null;resolve?.(true);}
  cancel() {this.generation++;const resolve=this.pending;this.pending=null;resolve?.(false);}
}
