import './index.css';
import './styles/globals.css';

import { useEffect } from 'react';
import { checkScreenSize } from '@udan/digital-assistant-sdk';
import HomePageUser from './components/HomePageUser';
import { PanelPositionProvider } from './contexts/PanelPositionContext';
import { AuthProvider } from './contexts/AuthContext';
import { Toaster } from './components/ui/sonner';
import { NotificationObserver } from './components/NotificationObserver';
import { addNotification } from './util/addNotification';

export default function App() {
    useEffect(() => {
        const screenResult = checkScreenSize();
        if (
            screenResult.enablePluginForScreen &&
            screenResult.showScreenAlert &&
            screenResult.message
        ) {
            // addNotification maps (title, description) -> Sonner(description || title, { description: description ? title : undefined })
            addNotification(
                screenResult.message,
                'Screen Resolution Notice',
                'warning',
            );
        }
    }, []);

    return (
        <AuthProvider>
            <PanelPositionProvider>
                <NotificationObserver />
                <HomePageUser />
                <Toaster position="top-right" richColors />
            </PanelPositionProvider>
        </AuthProvider>
    );
}
