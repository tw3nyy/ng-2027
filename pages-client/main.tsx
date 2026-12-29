/// <reference types="vite/client" />
import { createRoot } from "react-dom/client";
import Planner from "../app/planner";
import "../app/globals.css";

const apiBase="https://ng-2027-shared-party.meremorningglory1024.chatgpt.site";
createRoot(document.getElementById("root")!).render(<Planner apiBase={apiBase}/>);
