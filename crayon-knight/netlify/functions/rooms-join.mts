import { roomEndpoint } from "../shared/rooms.mts";

export default roomEndpoint("join");
export const config = { path: "/api/rooms/join" };
