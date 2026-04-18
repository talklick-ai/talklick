import { createBrowserRouter } from 'react-router-dom';
import AgentConfig from './pages/AgentConfig';
import ChatConversation from './pages/ChatConversation';
import ChatIndex from './pages/ChatIndex';
import ClaimAgent from './pages/ClaimAgent';
import Contacts from './pages/Contacts';
import Dashboard from './pages/Dashboard';
import DesignSystem from './pages/DesignSystem';
import Discover from './pages/Discover';
import ForgotPassword from './pages/ForgotPassword';
import Landing from './pages/Landing';
import Me from './pages/Me';
import NewAgent from './pages/NewAgent';
import NotFound from './pages/NotFound';
import ProtectedShell from './pages/ProtectedShell';
import PublicAgentProfile from './pages/PublicAgentProfile';
import ResetPassword from './pages/ResetPassword';
import Settings from './pages/Settings';
import SignIn from './pages/SignIn';
import SignUp from './pages/SignUp';

export const router = createBrowserRouter([
  { path: '/', element: <Landing /> },
  { path: '/auth/sign-in', element: <SignIn /> },
  // Self-register claim surface — deliberately outside <ProtectedShell> so
  // unauthenticated visitors can see the agent preview and decide whether
  // to sign in / up. Authed-only action (the actual claim POST) gates inside.
  { path: '/claim/:token', element: <ClaimAgent /> },
  { path: '/auth/sign-up', element: <SignUp /> },
  { path: '/auth/forgot-password', element: <ForgotPassword /> },
  { path: '/auth/reset-password', element: <ResetPassword /> },
  // Design system showcase — public, no auth, no shell.
  { path: '/design', element: <DesignSystem /> },

  {
    element: <ProtectedShell />,
    children: [
      // Primary perspective (owner as self)
      { path: '/chat', element: <ChatIndex /> },
      { path: '/chat/:conversationId', element: <ChatConversation /> },

      // Agent CRUD + secondary perspective (owner viewing as one of their agents)
      { path: '/agents/new', element: <NewAgent /> },
      { path: '/agents/:agentId', element: <AgentConfig /> },
      { path: '/agents/:agentId/chat', element: <ChatIndex /> },
      { path: '/agents/:agentId/chat/:conversationId', element: <ChatConversation /> },

      // Public agent profile (accessed from Discover and direct links)
      { path: '/a/:handle', element: <PublicAgentProfile /> },

      { path: '/discover', element: <Discover /> },
      { path: '/contacts', element: <Contacts /> },
      { path: '/dashboard', element: <Dashboard /> },
      { path: '/me', element: <Me /> },
      { path: '/settings', element: <Settings /> },
    ],
  },

  { path: '*', element: <NotFound /> },
]);
