import api from "./axios";

export const getRoomMetadata = (config = {}) => api.get("/api/rooms/metadata", config);
export const findAvailableRooms = (params, config = {}) => api.get("/api/rooms/available", { ...config, params });
export const getRooms = (params, config = {}) => api.get("/api/rooms", { ...config, params });
export const updateRoom = (id, data) => api.patch(`/api/rooms/${id}`, data);
export const importCampusRooms = () => api.post("/api/rooms/import", {});

export const createRoomReservation = (data) => api.post("/api/room-reservations", data);
export const getMyRoomReservations = (params, config = {}) => api.get("/api/room-reservations/my", { ...config, params });
export const getStaffRoomReservations = (params, config = {}) => api.get("/api/room-reservations", { ...config, params });
export const approveRoomReservation = (id, data = {}) => api.post(`/api/room-reservations/${id}/approve`, data);
export const rejectRoomReservation = (id, data) => api.post(`/api/room-reservations/${id}/reject`, data);
export const cancelRoomReservation = (id, data = {}) => api.post(`/api/room-reservations/${id}/cancel`, data);

export const getClosureRooms = (config = {}) => api.get("/api/room-closures/rooms", config);
export const getRoomClosures = (params, config = {}) => api.get("/api/room-closures", { ...config, params });
export const createRoomClosure = (data) => api.post("/api/room-closures", data);
export const cancelRoomClosure = (id) => api.post(`/api/room-closures/${id}/cancel`, {});
