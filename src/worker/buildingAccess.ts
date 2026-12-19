export interface BuildingAccessEnv {
  BUILDING_MODE?: string;
  DEYE_STATION_ID?: string;
  APP_PIN?: string;
  SESSION_SECRET?: string;
}

export function isBuilding(env: BuildingAccessEnv): boolean {
  return env.BUILDING_MODE === "1";
}

export function buildingStationId(env: BuildingAccessEnv): string | null {
  const id = env.DEYE_STATION_ID;
  return id && /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? id : null;
}

export function buildingOperatorReady(env: BuildingAccessEnv): boolean {
  return buildingStationId(env) != null && (env.SESSION_SECRET?.length ?? 0) >= 32 &&
    /^[0-9]{6,8}$/.test(env.APP_PIN ?? "");
}

const publicRoutes = new Set(["/api/building/status", "/api/history", "/api/totals"]);

export function isPublicBuildingRead(req: Request): boolean {
  return req.method === "GET" && publicRoutes.has(new URL(req.url).pathname);
}
