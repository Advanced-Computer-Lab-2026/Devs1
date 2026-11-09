// Use the installed browser for merge checks; never download a browser binary.
import { chromium } from "playwright";
const launch = chromium.launch.bind(chromium);
chromium.launch = (options = {}) => launch({ ...options, channel: options.channel || "msedge" });
