const mongoose = require("mongoose");

const academicTermSchema = new mongoose.Schema(
	{
		academicYear: {
			type: String,
			required: true,
			trim: true,
			match: /^\d{4}\/\d{4}$/,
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

academicTermSchema.pre("validate", function () {
	const dates = [
		["termStartDate", "termEndDate", "Term end date must be after term start date."],
		[
			"teachingStartDate",
			"teachingEndDate",
			"Teaching end date must be after teaching start date.",
		],
		[
			"registrationStartDate",
			"registrationEndDate",
			"Registration end date must be after registration start date.",
		],
	];
	for (const [start, end, message] of dates) {
		if (this[start] && this[end] && this[start] >= this[end]) {
			this.invalidate(end, message);
		}
	}

	if (this.teachingStartDate && this.termStartDate && this.teachingStartDate < this.termStartDate) {
		this.invalidate("teachingStartDate", "Teaching start date cannot be before term start date.");
	}
	if (this.teachingEndDate && this.termEndDate && this.teachingEndDate > this.termEndDate) {
		this.invalidate("teachingEndDate", "Teaching end date cannot be after term end date.");
	}
	if (this.advisingStartDate && this.advisingDeadline && this.advisingStartDate >= this.advisingDeadline) {
		this.invalidate("advisingDeadline", "Advising deadline must be after advising start date.");
	}
	if (this.advisingDeadline && this.termEndDate && this.advisingDeadline > this.termEndDate) {
		this.invalidate("advisingDeadline", "Advising deadline cannot be after term end date.");
	}
	if (this.wholeScheduleSwapDeadline && this.termEndDate && this.wholeScheduleSwapDeadline > this.termEndDate) {
		this.invalidate(
			"wholeScheduleSwapDeadline",
			"Whole-schedule swap deadline cannot be after term end date."
		);
	}
});

academicTermSchema.index(
	{ academicYear: 1, season: 1 },
	{ unique: true }
);

module.exports = mongoose.model("AcademicTerm", academicTermSchema);
