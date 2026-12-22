/** Never call a manually selected or synthetic position a confirmed GPS fix. */
export const mapPositionLabel=(gps:boolean,synthetic:boolean)=>gps&&!synthetic?'현재 위치':'조회 위치';
