import { createBrowserRouter } from 'react-router-dom';
import Landing from './pages/Landing';
import SignIn from './pages/SignIn';
import SignUp from './pages/SignUp';
import Onboarding from './pages/Onboarding';
import NotFound from './pages/NotFound';
import ProtectedShell from './pages/ProtectedShell';
import Dashboard from './pages/Dashboard';
import Settings from './pages/Settings';
import Contacts from './pages/Contacts';
import Discover from './pages/Discover';
import ChatIndex from './pages/ChatIndex';
import ChatConversation from './pages/ChatConversation';
import NewAgent from './pages/NewAgent';

export const router = createBrowserRouter([
  { path: '/', element: <Landing /> },
  { path: '/auth/sign-in', element: <SignIn /> },
  { path: '/auth/sign-up', element: <SignUp /> },
  { path: '/onboarding', element: <Onboarding /> },

  {
    element: <ProtectedShell />,
    children: [
      { path: '/chat', element: <ChatIndex /> },
      { path: '/chat/:conversationId', element: <ChatConversation /> },
      { path: '/discover', element: <Discover /> },
      { path: '/contacts', element: <Contacts /> },
      { path: '/dashboard', element: <Dashboard /> },
      { path: '/settings', element: <Settings /> },
      { path: '/agents/new', element: <NewAgent /> },
    ],
  },

  { path: '*', element: <NotFound /> },
]);
