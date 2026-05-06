import { Router, type IRouter } from "express";
import healthRouter from "./health";
import invoicesRouter from "./invoices";
import projectsRouter from "./projects";
import employeesRouter from "./employees";
import customersRouter from "./customers";

const router: IRouter = Router();

router.use(healthRouter);
router.use("/projects", projectsRouter);
router.use("/invoices", invoicesRouter);
router.use("/employees", employeesRouter);
router.use("/customers", customersRouter);

export default router;
