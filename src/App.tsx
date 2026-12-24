import './styles/globals.css';

import { useEffect } from 'react';
import { checkScreenSize } from '@udan/digital-assistant-sdk';
import HomePageUser from './app/HomePageUser';
import { PanelPositionProvider } from './app/PanelPositionContext';
import { AuthProvider } from './features/auth/AuthContext';
import { Toaster } from './ui/sonner';
import { NotificationObserver } from './app/NotificationObserver';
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
