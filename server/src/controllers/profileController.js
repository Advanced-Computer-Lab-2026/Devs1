const { getMyProfile } = require("../services/profileService");

const getMyProfileController = async (req, res) => {
  try {
    const profile = await getMyProfile(req.user.id);
    res.status(200).json(profile);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load user profile:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load your profile.",
    });
  }
};

module.exports = { getMyProfileController };
