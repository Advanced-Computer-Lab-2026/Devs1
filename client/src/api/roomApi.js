import api from "./axios";
export const getRoomMetadata = (config = {}) => api.get("/api/rooms/metadata", config);
export const findAvailableRooms = (params, config = {}) => api.get("/api/rooms/available", { ...config, params });
export const getRooms = (params, config = {}) => api.get("/api/rooms", { ...config, params });
export const updateRoom = (id, data) => api.patch(`/api/rooms/${id}`, data);
export const importCampusRooms = () => api.post("/api/rooms/import", {});
