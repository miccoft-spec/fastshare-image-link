import { Router, type IRouter } from "express";
import healthRouter from "./health";
import invoicesRouter from "./invoices";
import projectsRouter from "./projects";
import employeesRouter from "./employees";

const router: IRouter = Router();

router.use(healthRouter);
router.use("/projects", projectsRouter);
router.use("/invoices", invoicesRouter);
router.use("/employees", employeesRouter);

export default router;
