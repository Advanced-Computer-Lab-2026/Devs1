const mongoose = require("mongoose");

const academicTermSchema = new mongoose.Schema(
	{
		academicYear: {
			type: String,
			required: true,
			trim: true,
		},

		season: {
			type: String,
			enum: ["WINTER", "SPRING", "SUMMER"],
			required: true,
		},

		termStartDate: {
			type: Date,
			required: true,
		},

		termEndDate: {
			type: Date,
			required: true,
		},

		teachingStartDate: {
			type: Date,
			required: true,
		},

		teachingEndDate: {
			type: Date,
			required: true,
		},

		registrationStartDate: {
			type: Date,
			required: true,
		},

		registrationEndDate: {
			type: Date,
			required: true,
		},

		advisingStartDate: {
			type: Date,
		},

		advisingDeadline: {
			type: Date,
			required: true,
		},

		wholeScheduleSwapDeadline: {
			type: Date,
			required: true,
		},
	},
	{
		timestamps: true,
	}
);

academicTermSchema.index(
	{ academicYear: 1, season: 1 },
	{ unique: true }
);

module.exports = mongoose.model("AcademicTerm", academicTermSchema);
