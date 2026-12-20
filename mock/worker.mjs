/* The mock Deye as a Worker, for the Workers-runtime tests. */
import { handleDeye } from "./deye.mjs";

export default { fetch: (request) => handleDeye(request) };
