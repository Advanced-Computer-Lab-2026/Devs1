import api from "./axios";

export const getMyProfile = () => api.get("/api/profile/me");
