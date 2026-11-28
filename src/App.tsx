import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { Layout, NavSection } from './components/Layout';
import { FleetOverviewPage } from './pages/FleetOverviewPage';
import { VehiclesPage } from './pages/VehiclesPage';
import { VehicleDossierPage } from './pages/VehicleDossierPage';
import { RequestsPage } from './pages/RequestsPage';
import { FuelPage } from './pages/FuelPage';
import { MaintenancePage } from './pages/MaintenancePage';
import { ReportsPage } from './pages/ReportsPage';
import { AdminPage } from './pages/AdminPage';

const AppShell: React.FC = () => {
  const { profile, loading } = useAuth();
  const [section, setSection] = useState<NavSection>('overview');
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const [selectedVehicleId, setSelectedVehicleId] = useState<number | null>(null);
  const [openCreateVehicle, setOpenCreateVehicle] = useState(false);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#070809] text-[#8A929A] flex flex-col items-center justify-center gap-2">
        <span className="font-display text-3xl font-bold tracking-[0.12em] text-white">PMT</span>
        <span className="text-xs text-[#6F7780]">Pelotão de Manutenção e Transporte</span>
      </div>
    );
  }

  if (!profile) {
    return <LoginScreen />;
  }

  const handleNavigate = (
    next: NavSection,
    params?: { categoryId?: number; vehicleId?: number }
  ) => {
    setSection(next);
    setSelectedVehicleId(params?.vehicleId ?? null);
    if (params?.categoryId !== undefined) {
      setSelectedCategoryId(params.categoryId);
    } else if (next !== 'vehicles') {
      setSelectedCategoryId(null);
    }
  };

  const openVehicleDossier = (vehicleId: number) => {
    setSection('vehicles');
    setSelectedVehicleId(vehicleId);
  };

  const breadcrumb = selectedVehicleId
    ? 'Viaturas / Prontuário Individual'
    : undefined;

  return (
    <Layout activeSection={section} breadcrumb={breadcrumb} onNavigate={handleNavigate}>
      {section === 'overview' && (
        <FleetOverviewPage
          onSelectCategory={(catId) => {
            setSelectedCategoryId(catId);
            setSelectedVehicleId(null);
            setSection('vehicles');
          }}
          onNavigate={(next) => handleNavigate(next)}
          onOpenNewVehicle={() => {
            setSelectedVehicleId(null);
            setOpenCreateVehicle(true);
            setSection('vehicles');
          }}
        />
      )}

      {section === 'vehicles' &&
        (selectedVehicleId ? (
          <VehicleDossierPage
            vehicleId={selectedVehicleId}
            onBack={() => setSelectedVehicleId(null)}
          />
        ) : (
          <VehiclesPage
            initialCategoryId={selectedCategoryId}
            openCreateInitially={openCreateVehicle}
            onConsumeCreateFlag={() => setOpenCreateVehicle(false)}
            onSelectVehicle={(id) => setSelectedVehicleId(id)}
          />
        ))}

      {section === 'requests' && <RequestsPage onOpenVehicle={openVehicleDossier} />}
      {section === 'fuel' && <FuelPage onOpenVehicle={openVehicleDossier} />}
      {section === 'maintenance' && <MaintenancePage onOpenVehicle={openVehicleDossier} />}
      {section === 'reports' && <ReportsPage />}
      {section === 'admin' && <AdminPage />}
    </Layout>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
