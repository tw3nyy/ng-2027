/// <reference types="vite/client" />
import { createRoot } from "react-dom/client";
import Planner from "../app/planner";
import image from "../public/midnight.webp";
import "../app/globals.css";

const apiBase="https://ng-2027-shared-party.meremorningglory1024.chatgpt.site";
document.documentElement.style.setProperty("--hero-art",`url("${image}")`);
createRoot(document.getElementById("root")!).render(<Planner apiBase={apiBase}/>);
