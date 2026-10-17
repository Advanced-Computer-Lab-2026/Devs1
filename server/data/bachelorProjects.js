// Bachelor projects used by seedBachelorProjects.js (requirement 60).
//
// Edit this file by hand, then check it and load it into the database:
//
//   node scripts/seeds/seedBachelorProjects.js --check   validate only, writes nothing
//   node scripts/seeds/seedBachelorProjects.js           create or update these projects
//
// Each project:
//   {
//     code: "BP-001",                 // unique, BP- followed by three digits
//     title: "Project title",         // 3-200 characters
//     description: "What the project is about ...",   // 10-5000 characters
//     supervisor: {
//       fullName: "Dr. Supervisor Name",              // the doctor holding the meetings
//       email: "supervisor.name@guc.edu.eg",          // optional, GUC staff email
//     },
//     majors: ["CS"],                 // required major(s): "CS" (CSEN) and/or "DMET"
//   }
//
// Projects are offered per term on the Bachelor offerings page, where the
// weekly meeting slots are set.
//
// The file is the source of truth for the projects it lists: a listed code is
// created or updated to match. Projects that are not in the file are never
// touched or deleted.

// Loaded from the supervisor/title list the user provided (2026-10-17). That
// list had no descriptions or majors: descriptions are generated from the
// supervisor and title, every project is open to both majors, and rows whose
// title was a link got a title derived from the link, with the link kept in the
// description. Edit any project here or on the Bachelor catalogue page.
module.exports = [
  {
    code: "BP-001",
    title: "Development of a phase-modulated DCF77 receiver",
    description: "Bachelor project supervised by Prof. Dr.-Ing. Marc Adrat: Development of a phase-modulated DCF77 receiver.",
    supervisor: { fullName: "Prof. Dr.-Ing. Marc Adrat" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-002",
    title: "Diffusion Model-Enhanced Environment Reconstruction in ISAC",
    description: "Bachelor project supervised by Prof. Dr.-Ing. Aydin Sezgin: Diffusion Model-Enhanced Environment Reconstruction in ISAC.",
    supervisor: { fullName: "Prof. Dr.-Ing. Aydin Sezgin" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-003",
    title: "Using Machine Learning for Distributed RISs-Assisted Localization",
    description: "Bachelor project supervised by Prof. Dr.-Ing. Aydin Sezgin: Using Machine Learning for Distributed RISs-Assisted Localization.",
    supervisor: { fullName: "Prof. Dr.-Ing. Aydin Sezgin" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-004",
    title: "Multiport Network Modeling and Optimization of Stacked Intelligent Metasurfaces",
    description: "Bachelor project supervised by Prof. Dr.-Ing. Aydin Sezgin: Multiport Network Modeling and Optimization of Stacked Intelligent Metasurfaces.",
    supervisor: { fullName: "Prof. Dr.-Ing. Aydin Sezgin" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-005",
    title: "Optimization in Multi-HAPS-Ground Integrated Network",
    description: "Bachelor project supervised by Prof. Dr.-Ing. Aydin Sezgin: Optimization in Multi-HAPS-Ground Integrated Network.",
    supervisor: { fullName: "Prof. Dr.-Ing. Aydin Sezgin" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-006",
    title: "Uncertainty Quantification for Neural Multipath Channel Prediction in FR3 Wireless Digital systems",
    description: "Bachelor project supervised by Prof. Dr.-Ing. Aydin Sezgin: Uncertainty Quantification for Neural Multipath Channel Prediction in FR3 Wireless Digital systems.",
    supervisor: { fullName: "Prof. Dr.-Ing. Aydin Sezgin" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-007",
    title: "Development of the Electrical System of a Railway Challenge Locomotive",
    description: "Bachelor project supervised by Prof. Raphael Pfaff: Development of the Electrical System of a Railway Challenge Locomotive.",
    supervisor: { fullName: "Prof. Raphael Pfaff" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-008",
    title: "Polymer Tribology: Plastics in Sliding and Rolling Contact",
    description: "Bachelor project supervised by Dr. Raimund Jaeger. Project page: https://www.iwm.fraunhofer.de/en/services/tribology/tribological-component-testing-system-analysis/polymer-tribology-plastics-in-sliding-rolling-contact.html",
    supervisor: { fullName: "Dr. Raimund Jaeger" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-009",
    title: "Communications / Signal Processing",
    description: "Bachelor project supervised by Prof. Dr. Robert Fischer: Communications / Signal Processing.",
    supervisor: { fullName: "Prof. Dr. Robert Fischer" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-010",
    title: "Manufacturing Execution Systems and their integration with autonomous robots on the shop floor / MES-Proc",
    description: "Bachelor project supervised by Prof. Dr. Manfred Reichert: Manufacturing Execution Systems and their integration with autonomous robots on the shop floor / MES-Proc.",
    supervisor: { fullName: "Prof. Dr. Manfred Reichert" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-011",
    title: "Ein-Klick-Robi",
    description: "Bachelor project supervised by Prof. Dr. Andreas Nüchter. Project page: https://www.informatik.uni-wuerzburg.de/robotics/projects/ein-klick-robi/",
    supervisor: { fullName: "Prof. Dr. Andreas Nüchter" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-012",
    title: "Self-optimizing industry 4.0 production plants",
    description: "Bachelor project supervised by Prof. Dr.-Ing. Frank Schrödel: Self-optimizing industry 4.0 production plants.",
    supervisor: { fullName: "Prof. Dr.-Ing. Frank Schrödel" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-013",
    title: "Intelligent empathetic cobots",
    description: "Bachelor project supervised by Prof. Dr.-Ing. Frank Schrödel: Intelligent empathetic cobots.",
    supervisor: { fullName: "Prof. Dr.-Ing. Frank Schrödel" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-014",
    title: "AirCap project",
    description: "Bachelor project supervised by Prof. Aamir Ahmad. Project page: https://www.aamirahmad.de/projects/aircap/",
    supervisor: { fullName: "Prof. Aamir Ahmad" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-015",
    title: "AeroShip project",
    description: "Bachelor project supervised by Prof. Aamir Ahmad. Project page: https://www.aamirahmad.de/projects/aeroship/",
    supervisor: { fullName: "Prof. Aamir Ahmad" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-016",
    title: "ActiveSLAM project",
    description: "Bachelor project supervised by Prof. Aamir Ahmad. Project page: https://www.aamirahmad.de/projects/activeslam/",
    supervisor: { fullName: "Prof. Aamir Ahmad" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-017",
    title: "WildCap project",
    description: "Bachelor project supervised by Prof. Aamir Ahmad. Project page: https://www.aamirahmad.de/projects/wildcap/",
    supervisor: { fullName: "Prof. Aamir Ahmad" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-018",
    title: "Intelligent urban mobile robots",
    description: "Bachelor project supervised by Prof. Dr.-Ing. Frank Schrödel: Intelligent urban mobile robots.",
    supervisor: { fullName: "Prof. Dr.-Ing. Frank Schrödel" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-019",
    title: "AI-based video analysis and robot automation with open source ERP-System iDempiere",
    description: "Bachelor project supervised by Prof. Dr. Frank Wolff: AI-based video analysis and robot automation with open source ERP-System iDempiere.",
    supervisor: { fullName: "Prof. Dr. Frank Wolff" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-020",
    title: "Robotic Process Automation with Large Language Models / CORA",
    description: "Bachelor project supervised by Prof. Dr. Manfred Reichert: Robotic Process Automation with Large Language Models / CORA.",
    supervisor: { fullName: "Prof. Dr. Manfred Reichert" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-021",
    title: "Service Computing project (topic from the available project topics list)",
    description: "Bachelor project supervised by Prof. Dr. Marco Aiello. Project page: https://www.iaas.uni-stuttgart.de/en/department-service-computing/studentprojects/available-project-topics/",
    supervisor: { fullName: "Prof. Dr. Marco Aiello" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-022",
    title: "Expansion of an Asset Administration Shell based Digital Twin-Framework: Implementation and Continuous Integration of Novel Functionalities into an Open-Source Software Solutions",
    description: "Bachelor project supervised by Dr.-Ing. Carsten Ellwein: Expansion of an Asset Administration Shell based Digital Twin-Framework: Implementation and Continuous Integration of Novel Functionalities into an Open-Source Software Solutions.",
    supervisor: { fullName: "Dr.-Ing. Carsten Ellwein" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-023",
    title: "Improving the Performance and Efficiency of Audio Question Answering",
    description: "Bachelor project supervised by Prof. Dr.-Ing. Bin Yang: Improving the Performance and Efficiency of Audio Question Answering.",
    supervisor: { fullName: "Prof. Dr.-Ing. Bin Yang" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-024",
    title: "LLM-based Generation of Executable Process Models from Natural Language Process Descriptions / BPMNGen",
    description: "Bachelor project supervised by Prof. Dr. Manfred Reichert: LLM-based Generation of Executable Process Models from Natural Language Process Descriptions / BPMNGen.",
    supervisor: { fullName: "Prof. Dr. Manfred Reichert" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-025",
    title: "LLM-Grounded Business Process Compliance / LLM-ProComp",
    description: "Bachelor project supervised by Prof. Dr. Manfred Reichert: LLM-Grounded Business Process Compliance / LLM-ProComp.",
    supervisor: { fullName: "Prof. Dr. Manfred Reichert" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-026",
    title: "AI-Based Virtual Rehabilitation Coach for Older Adults",
    description: "Bachelor project supervised by Prof. Dr. Dirk Reichardt: AI-Based Virtual Rehabilitation Coach for Older Adults.",
    supervisor: { fullName: "Prof. Dr. Dirk Reichardt" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-027",
    title: "Digital Twin of an Age-Friendly Smart Home for Healthy Ageing",
    description: "Bachelor project supervised by Prof. Dr. Dirk Reichardt: Digital Twin of an Age-Friendly Smart Home for Healthy Ageing.",
    supervisor: { fullName: "Prof. Dr. Dirk Reichardt" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-028",
    title: "Parity-check Estimation with Linear Binary Algebra",
    description: "Bachelor project supervised by Prof. Dr.-Ing. Marc Adrat: Parity-check Estimation with Linear Binary Algebra.",
    supervisor: { fullName: "Prof. Dr.-Ing. Marc Adrat" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-029",
    title: "Codeword Length Estimation with Linear Binary Algebra",
    description: "Bachelor project supervised by Prof. Dr.-Ing. Marc Adrat: Codeword Length Estimation with Linear Binary Algebra.",
    supervisor: { fullName: "Prof. Dr.-Ing. Marc Adrat" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-030",
    title: "Fundamental Studies on the Cooling of High-Power Semiconductors Using Dispersed Air-Water Mixtures",
    description: "Bachelor project supervised by Prof. Dr.-Ing. Andreas Griesinger: Fundamental Studies on the Cooling of High-Power Semiconductors Using Dispersed Air-Water Mixtures.",
    supervisor: { fullName: "Prof. Dr.-Ing. Andreas Griesinger" },
    majors: ["CS", "DMET"],
  },
  {
    code: "BP-031",
    title: "3D 6-DoF Printing",
    description: "Bachelor project supervised by Prof. Dr. Andreas Nüchter. Project page: https://www.informatik.uni-wuerzburg.de/robotics/projects/3d-6dof-printing/",
    supervisor: { fullName: "Prof. Dr. Andreas Nüchter" },
    majors: ["CS", "DMET"],
  },
];
