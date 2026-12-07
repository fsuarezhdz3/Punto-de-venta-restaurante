import React, { useState, useEffect, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  Modal,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Switch,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { API_URL } from '../config/api';

const esElegibleMenuDia = (item) => {
  if (!item) return false;
  const t = (item.tipo || '').toLowerCase();
  const esBebida = t === 'bebida' || t === 'bebidas' || t === 'agua' || t === 'aguas';
  const esValido =
    t === 'comida' ||
    t === 'comidas' ||
    t === 'entrada' ||
    t === 'entradas' ||
    esBebida ||
    t.includes('guarnic') ||
    t === 'postre' ||
    t === 'postres';

  if (!esValido) return false;

  if (esBebida) {
    const aplica =
      item.aplica_paquete !== undefined && item.aplica_paquete !== null
        ? Number(item.aplica_paquete) === 1
        : true;
    if (!aplica) return false;
  }

  return true;
};

const coincideCategoria = (item, cat) => {
  if (!cat || cat === 'Todas') return true;
  const t = (item.tipo || '').toLowerCase();
  const catLower = cat.toLowerCase();
  if (catLower === 'comida') return t === 'comida' || t === 'comidas';
  if (catLower === 'entradas') return t === 'entrada' || t === 'entradas';
  if (catLower === 'aguas') return t === 'bebida' || t === 'bebidas' || t === 'agua' || t === 'aguas';
  if (catLower === 'guarniciones') return t.includes('guarnic');
  if (catLower === 'postres') return t === 'postre' || t === 'postres';
  return true;
};

export default function ModalExcepcionesMenu({ visible, onClose, alimentosCat = [], onSaved }) {
  const [excepcionesMap, setExcepcionesMap] = useState({});
  const [catFiltro, setCatFiltro] = useState('Comida');
  const [busqueda, setBusqueda] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (visible) {
      const inicial = {};
      (alimentosCat || []).forEach((a) => {
        if (Number(a.excepcion_diseno || 0) === 1) {
          inicial[a.id] = true;
        }
      });
      setExcepcionesMap(inicial);
      setBusqueda('');
      setErrorMsg('');
    }
  }, [visible]);

  const itemsElegibles = useMemo(
    () => (alimentosCat || []).filter(esElegibleMenuDia),
    [alimentosCat]
  );

  const itemsFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return itemsElegibles
      .filter((item) => coincideCategoria(item, catFiltro))
      .filter((item) => !q || (item.nombre || '').toLowerCase().includes(q))
      .sort((a, b) => {
        // Mostrar primero los marcados como excepción, luego los activos hoy, luego alfabético
        const exA = excepcionesMap[a.id] ? 1 : 0;
        const exB = excepcionesMap[b.id] ? 1 : 0;
        if (exA !== exB) return exB - exA;
        const actA = Number(a.estado) === 1 ? 1 : 0;
        const actB = Number(b.estado) === 1 ? 1 : 0;
        if (actA !== actB) return actB - actA;
        return (a.nombre || '').localeCompare(b.nombre || '');
      });
  }, [itemsElegibles, catFiltro, busqueda, excepcionesMap]);

  const totalExcepciones = useMemo(
    () => Object.keys(excepcionesMap).filter((id) => excepcionesMap[id]).length,
    [excepcionesMap]
  );

  const toggleExcepcion = (id) => {
    setExcepcionesMap((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const setExcepcionValor = (id, valor) => {
    setExcepcionesMap((prev) => ({
      ...prev,
      [id]: Boolean(valor),
    }));
  };

  const handleGuardar = async () => {
    if (guardando) return;
    setGuardando(true);
    setErrorMsg('');

    const idsExcepciones = Object.keys(excepcionesMap)
      .filter((id) => excepcionesMap[id])
      .map(Number);

    try {
      const res = await fetch(`${API_URL}/alimentos/excepciones-diseno`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idsExcepciones }),
      });
      const data = await res.json();

      if (res.ok && data.ok) {
        if (typeof onSaved === 'function') {
          await onSaved();
        }
        onClose();
      } else {
        setErrorMsg(data.error || 'No se pudieron guardar las excepciones.');
      }
    } catch (e) {
      setErrorMsg('Error de conexión al guardar las excepciones.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          {/* Header */}
          <View style={styles.headerRow}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={styles.headerIconBadge}>
                  <Ionicons name="eye-off-outline" size={18} color="#7C3AED" />
                </View>
                <Text style={styles.headerTitle}>Excepciones de Diseño de Menú</Text>
              </View>
              <Text style={styles.headerSub}>
                Los platillos activados aquí NO aparecerán en la plantilla de Diseñar Imagen, aunque estén activos en el Menú del Día (ej. comidas solo para guisados de antojitos).
              </Text>
            </View>

            <TouchableOpacity onPress={onClose} disabled={guardando} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close-circle-outline" size={26} color="#64748B" />
            </TouchableOpacity>
          </View>

          {/* Filtros de categoría */}
          <View style={styles.chipsRow}>
            {[
              { id: 'Comida', label: 'Comida' },
              { id: 'Entradas', label: 'Entradas' },
              { id: 'Aguas', label: 'Aguas / Bebidas' },
              { id: 'Guarniciones', label: 'Guarniciones' },
              { id: 'Postres', label: 'Postres' },
              { id: 'Todas', label: 'Todas' },
            ].map((cat) => (
              <TouchableOpacity
                key={cat.id}
                style={[styles.chip, catFiltro === cat.id && styles.chipActive]}
                onPress={() => setCatFiltro(cat.id)}
                activeOpacity={0.8}
              >
                <Text style={[styles.chipText, catFiltro === cat.id && styles.chipTextActive]}>
                  {cat.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Buscador + Contador */}
          <View style={styles.searchBarRow}>
            <View style={styles.searchInputBox}>
              <Ionicons name="search-outline" size={16} color="#64748B" style={{ marginRight: 6 }} />
              <TextInput
                style={styles.searchInput}
                placeholder="Buscar platillo..."
                placeholderTextColor="#94A3B8"
                value={busqueda}
                onChangeText={setBusqueda}
              />
              {busqueda.length > 0 && (
                <TouchableOpacity onPress={() => setBusqueda('')}>
                  <Ionicons name="close-circle" size={16} color="#94A3B8" />
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.counterPill}>
              <Ionicons name="eye-off" size={13} color="#7C3AED" style={{ marginRight: 4 }} />
              <Text style={styles.counterPillText}>
                {totalExcepciones} {totalExcepciones === 1 ? 'excepción' : 'excepciones'}
              </Text>
            </View>
          </View>

          {errorMsg ? (
            <View style={styles.errorBox}>
              <Ionicons name="warning-outline" size={16} color="#DC2626" style={{ marginRight: 6 }} />
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}

          {/* Lista de platillos */}
          <ScrollView style={styles.listScroll} contentContainerStyle={{ gap: 8, paddingBottom: 6 }}>
            {itemsFiltrados.length === 0 ? (
              <View style={styles.emptyBox}>
                <Ionicons name="restaurant-outline" size={34} color="#CBD5E1" style={{ marginBottom: 6 }} />
                <Text style={styles.emptyText}>No se encontraron platillos en esta categoría.</Text>
              </View>
            ) : (
              itemsFiltrados.map((item) => {
                const esExcepcion = !!excepcionesMap[item.id];
                const activoHoy = Number(item.estado) === 1;
                return (
                  <View
                    key={item.id}
                    style={[styles.itemRow, esExcepcion && styles.itemRowExcepcion]}
                  >
                    <TouchableOpacity
                      style={{ flex: 1, paddingRight: 10 }}
                      onPress={() => toggleExcepcion(item.id)}
                      activeOpacity={0.75}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                        <Text style={styles.itemNombre}>{item.nombre}</Text>
                        {activoHoy && (
                          <View style={styles.badgeActivoHoy}>
                            <Text style={styles.badgeActivoHoyText}>En Menú Hoy</Text>
                          </View>
                        )}
                        {esExcepcion && (
                          <View style={styles.badgeOculto}>
                            <Text style={styles.badgeOcultoText}>Oculto en diseño</Text>
                          </View>
                        )}
                      </View>
                      <Text style={styles.itemSub}>
                        {item.tipo} • ${item.precio}.00
                      </Text>
                    </TouchableOpacity>

                    <Switch
                      value={esExcepcion}
                      onValueChange={(val) => setExcepcionValor(item.id, val)}
                      trackColor={{ false: '#CBD5E1', true: '#DDD6FE' }}
                      thumbColor={esExcepcion ? '#7C3AED' : '#64748B'}
                      style={Platform.OS === 'web' ? { cursor: 'pointer' } : undefined}
                    />
                  </View>
                );
              })
            )}
          </ScrollView>

          {/* Footer */}
          <View style={styles.footerRow}>
            <TouchableOpacity
              style={styles.btnCancelar}
              onPress={onClose}
              disabled={guardando}
              activeOpacity={0.8}
            >
              <Text style={styles.btnCancelarText}>Cancelar</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.btnGuardar, guardando && { opacity: 0.7 }]}
              onPress={handleGuardar}
              disabled={guardando}
              activeOpacity={0.85}
            >
              {guardando ? (
                <ActivityIndicator size="small" color="#FFFFFF" style={{ marginRight: 6 }} />
              ) : (
                <Ionicons name="checkmark-circle" size={18} color="#FFFFFF" style={{ marginRight: 6 }} />
              )}
              <Text style={styles.btnGuardarText}>
                {guardando ? 'Guardando...' : 'Guardar Excepciones'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    width: '100%',
    maxWidth: 620,
    maxHeight: '90%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 14,
    elevation: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  headerIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: '#F3E8FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
  },
  headerSub: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 5,
    lineHeight: 17,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 20,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  chipActive: {
    backgroundColor: '#7C3AED',
    borderColor: '#7C3AED',
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  searchBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  searchInputBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 38,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#0F172A',
  },
  counterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3E8FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    paddingHorizontal: 10,
    height: 38,
    borderRadius: 10,
  },
  counterPillText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#7C3AED',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    padding: 9,
    marginBottom: 10,
  },
  errorText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#DC2626',
    flex: 1,
  },
  listScroll: {
    flexShrink: 1,
    maxHeight: 360,
    marginBottom: 12,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 28,
  },
  emptyText: {
    fontSize: 13,
    color: '#64748B',
    fontWeight: '600',
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  itemRowExcepcion: {
    backgroundColor: '#FAF5FF',
    borderColor: '#D8B4FE',
  },
  itemNombre: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  itemSub: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 2,
    fontWeight: '600',
  },
  badgeActivoHoy: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  badgeActivoHoyText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#15803D',
  },
  badgeOculto: {
    backgroundColor: '#EDE9FE',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  badgeOcultoText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#6D28D9',
  },
  footerRow: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  btnCancelar: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnCancelarText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#475569',
  },
  btnGuardar: {
    flex: 1.4,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#7C3AED',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnGuardarText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
