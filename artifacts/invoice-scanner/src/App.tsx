import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import { Layout } from "@/components/layout";
import Projects from "@/pages/projects";
import ProjectDetail from "@/pages/project-detail";
import ProjectInvoices from "@/pages/project-invoices";
import ProjectReport from "@/pages/project-report";
import Dashboard from "@/pages/dashboard";
import Invoices from "@/pages/invoices";
import InvoiceDetail from "@/pages/invoice-detail";
import Analyze from "@/pages/analyze";
import IssueInvoice from "@/pages/issue-invoice";
import CorporateTax from "@/pages/corporate-tax";
import Employees from "@/pages/employees";
import CategoryReport from "@/pages/category-report";
import ProjectCustomers from "@/pages/project-customers";
import { useParams } from "wouter";

function GlobalCategoryReport() {
  return <CategoryReport />;
}

function ProjectCategoryReport() {
  const params = useParams<{ id: string }>();
  return <CategoryReport projectId={Number(params.id)} />;
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

function ProjectDashboard() {
  const params = useParams<{ id: string }>();
  return <Dashboard projectId={Number(params.id)} />;
}

function Router() {
  return (
    <Layout>
      <Switch>
        <Route path="/" component={Projects} />
        <Route path="/projects/:id" component={ProjectDetail} />
        <Route path="/projects/:id/invoices" component={ProjectInvoices} />
        <Route path="/projects/:id/report" component={ProjectReport} />
        <Route path="/projects/:id/dashboard" component={ProjectDashboard} />
        <Route path="/invoices" component={Invoices} />
        <Route path="/invoices/:id" component={InvoiceDetail} />
        <Route path="/analyze/:jobId" component={Analyze} />
        <Route path="/issue-invoice" component={IssueInvoice} />
        <Route path="/projects/:id/corporate-tax" component={CorporateTax} />
        <Route path="/projects/:id/employees" component={Employees} />
        <Route path="/category-report" component={GlobalCategoryReport} />
        <Route path="/projects/:id/category-report" component={ProjectCategoryReport} />
        <Route path="/projects/:id/customers" component={ProjectCustomers} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL?.replace(/\/$/, "") || ""}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
