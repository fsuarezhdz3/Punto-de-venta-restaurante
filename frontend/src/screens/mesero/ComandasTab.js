import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { API_URL } from '../../config/api';
import ModalTicketPreview from '../../components/ModalTicketPreview';

const limpiarZona = (str = '') => {
  if (!str) return '';
  return String(str).replace(/-[a-zA-Z0-9_]+$/g, '').trim();
};

export default function ComandasTab() {
  const { width = 1000 } = useWindowDimensions() || {};
  const isDesktop = width >= 768;

  const [todosLosPedidos, setTodosLosPedidos] = useState([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [ordenesExpandidas, setOrdenesExpandidas] = useState({});

  // Modal Ticket Preview (solo impresión, sin cobro)
  const [modalTicketVisible, setModalTicketVisible] = useState(false);
  const [ticketComandaSeleccionada, setTicketComandaSeleccionada] = useState(null);

  const cargarTodasLasOrdenes = async (mostrarLoading = false) => {
    try {
      if (mostrarLoading) setLoading(true);
      const res = await fetch(`${API_URL}/pedidos/todas-las-mesas`);
      const data = await res.json();
      if (res.ok && data.items) {
        setTodosLosPedidos(data.items);
      } else {
        setTodosLosPedidos([]);
      }
    } catch (e) {
      console.log('Error al consultar comandas activas en mesero:', e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    cargarTodasLasOrdenes(true);
    const timer = setInterval(() => {
      cargarTodasLasOrdenes(false);
    }, 3000);
    return () => clearInterval(timer);
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    cargarTodasLasOrdenes(false);
  };

  const toggleExpandirOrden = (numOrden) => {
    setOrdenesExpandidas((prev) => ({
      ...prev,
      [numOrden]: !prev[numOrden],
    }));
  };

  const abrirTicketModal = async (ord) => {
    let comandaConPagos = { ...ord };
    if (ord && ord.num_orden && (!ord.pagos || ord.pagos.length === 0)) {
      try {
        const res = await fetch(`${API_URL}/pedidos/orden/${ord.num_orden}/pagos`);
        if (res.ok) {
          const data = await res.json();
          if (data && data.pagos && data.pagos.length > 0) {
            comandaConPagos.pagos = data.pagos;
          }
        }
      } catch (e) {
        console.log('Error al consultar pagos para ticket:', e.message);
      }
    }
    setTicketComandaSeleccionada(comandaConPagos);
    setModalTicketVisible(true);
  };

  // Agrupar los elementos por num_orden igual que en Admin
  const agruparPorOrden = (itemsList) => {
    const map = {};
    itemsList.forEach((item) => {
      const n = item.num_orden;
      if (!map[n]) {
        map[n] = {
          num_orden: n,
          num_mesa: item.num_mesa,
          mesero: item.mesero,
          fecha_pedido: item.fecha_pedido,
          metodo_pago: item.metodo_pago,
          corte: item.corte,
          items: [],
          total: 0,
        };
      }
      map[n].items.push(item);
      map[n].total += Number(item.costo) || 0;
    });
    return Object.values(map);
  };

  const ordenesAgrupadas = agruparPorOrden(todosLosPedidos);
  const comandasActivas = ordenesAgrupadas.filter((ord) =>
    ord.items.some((i) => Number(i.estado) !== 4)
  );

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.tabContentContainer}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#0D9488']} />
        }
      >
        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.sectionTitle}>Comandas Activas</Text>
            <Text style={styles.sectionSub}>
              Consulta las mesas activas e imprime el ticket de cuenta
            </Text>
          </View>
        </View>

        {loading && !refreshing ? (
          <ActivityIndicator size="large" color="#0D9488" style={{ marginVertical: 30 }} />
        ) : comandasActivas.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="restaurant-outline" size={54} color="#CBD5E1" style={{ marginBottom: 10 }} />
            <Text style={styles.emptyTitle}>No hay comandas activas</Text>
            <Text style={styles.emptySub}>
              Las órdenes enviadas por los meseros aparecerán aquí.
            </Text>
          </View>
        ) : (
          <View style={[styles.comandaListContainer, isDesktop && styles.comandaListContainerGrid]}>
            {comandasActivas.map((ord) => {
              const estaExpandida = !!ordenesExpandidas[ord.num_orden];
              const esParaLlevar = Number(ord.num_mesa) >= 100;

              return (
                <View key={ord.num_orden} style={[styles.comandaCard, isDesktop && styles.comandaCardGrid]}>
                  <TouchableOpacity
                    style={styles.comandaHeaderTouchable}
                    onPress={() => toggleExpandirOrden(ord.num_orden)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.comandaTitleCol}>
                      <View style={[styles.mesaBadge, esParaLlevar && styles.mesaBadgeParaLlevar]}>
                        <Ionicons
                          name={esParaLlevar ? 'bag-handle-outline' : 'restaurant-outline'}
                          size={14}
                          color={esParaLlevar ? '#C2410C' : '#0D9488'}
                          style={{ marginRight: 4 }}
                        />
                        <Text style={[styles.mesaBadgeText, esParaLlevar && styles.mesaBadgeTextParaLlevar]}>
                          {esParaLlevar ? `Para llevar #${ord.num_mesa}` : `Mesa #${ord.num_mesa}`}
                        </Text>
                      </View>
                      <Text style={styles.numOrdenText}>Orden #{ord.num_orden}</Text>
                    </View>

                    <View style={styles.comandaRightCol}>
                      <Text style={styles.totalMontoText}>${ord.total}.00</Text>
                      <Ionicons
                        name={estaExpandida ? 'chevron-up-outline' : 'chevron-down-outline'}
                        size={18}
                        color="#64748B"
                        style={{ marginLeft: 6 }}
                      />
                    </View>
                  </TouchableOpacity>

                  {estaExpandida && (
                    <View style={styles.detallesOrdenBox}>
                      <Text style={styles.detallesHeaderTitle}>Detalles de la Comanda:</Text>
                      {ord.items.map((item, idx) => {
                        const guarnicionesList = [item.guarnicion1, item.guarnicion2].filter(Boolean).join(', ');
                        const esCobrado = Number(item.estado) === 4;
                        const tituloPrincipal =
                          limpiarZona(item.alimento) ||
                          limpiarZona(item.entrada) ||
                          limpiarZona(item.guarnicion1) ||
                          limpiarZona(item.bebida) ||
                          'Platillo';

                        return (
                          <View
                            key={item.id || idx}
                            style={[styles.detalleItemRow, esCobrado && { opacity: 0.65 }]}
                          >
                            <View style={styles.detalleItemHeaderRow}>
                              <Text style={styles.detalleAlimentoNombre}>
                                • {tituloPrincipal}{' '}
                                <Text style={styles.itemCostoInline}>(${item.costo}.00)</Text>
                              </Text>

                              {esCobrado && (
                                <View style={styles.badgeCobradoPill}>
                                  <Text style={styles.badgeCobradoPillText}>✓ Cobrado</Text>
                                </View>
                              )}
                            </View>

                            {item.alimento && item.entrada ? (
                              <Text style={styles.detalleSubText}>
                                🥗 Entrada: {limpiarZona(item.entrada)}
                              </Text>
                            ) : null}

                            {guarnicionesList ? (
                              <Text style={styles.detalleSubText}>
                                🍟 Guarniciones: {limpiarZona(guarnicionesList)}
                              </Text>
                            ) : null}

                            {item.guiso ? (
                              <Text style={styles.detalleSubText}>
                                🔥 Guiso: {limpiarZona(item.guiso)}
                              </Text>
                            ) : null}

                            {item.bebida && (item.alimento || item.entrada || item.guarnicion1) ? (
                              <Text style={styles.detalleSubText}>
                                🥤 Bebida: {limpiarZona(item.bebida)}
                              </Text>
                            ) : null}

                            {item.extras ? (
                              <Text style={styles.detalleSubText}>
                                ✨ Extras: {limpiarZona(item.extras)}
                              </Text>
                            ) : null}

                            {item.comentarios ? (
                              <Text style={styles.detalleComentarioText}>
                                💬 Comentarios: "{item.comentarios}"
                              </Text>
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  )}

                  {/* Solo botón de Imprimir Ticket (sin cobro desde mesero) */}
                  <View style={styles.comandaFooterActions}>
                    <TouchableOpacity
                      style={styles.btnImprimirTicket}
                      onPress={() => abrirTicketModal(ord)}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="print-outline" size={18} color="#0F766E" style={{ marginRight: 6 }} />
                      <Text style={styles.btnImprimirTicketText}>Imprimir Ticket</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* MODAL TICKET PREVIEW */}
      <ModalTicketPreview
        visible={modalTicketVisible}
        comanda={ticketComandaSeleccionada}
        opcionesCobro={{}}
        onClose={() => setModalTicketVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  tabContentContainer: {
    padding: 16,
    paddingBottom: 28,
  },
  sectionHeader: {
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0F172A',
  },
  sectionSub: {
    fontSize: 13,
    color: '#64748B',
    marginTop: 2,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 40,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginTop: 20,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#334155',
    marginBottom: 4,
  },
  emptySub: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
  },
  comandaListContainer: {
    gap: 14,
  },
  comandaListContainerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 14,
  },
  comandaCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  comandaCardGrid: {
    width: '49.2%',
  },
  comandaHeaderTouchable: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  comandaTitleCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  mesaBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#CCFBF1',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#99F6E4',
  },
  mesaBadgeParaLlevar: {
    backgroundColor: '#FFEDD5',
    borderColor: '#FDBA74',
  },
  mesaBadgeText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F766E',
  },
  mesaBadgeTextParaLlevar: {
    color: '#C2410C',
  },
  numOrdenText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
  comandaRightCol: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  totalMontoText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  detallesOrdenBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    marginTop: 12,
    gap: 8,
  },
  detallesHeaderTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 2,
  },
  detalleItemRow: {
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingBottom: 6,
  },
  detalleItemHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  detalleAlimentoNombre: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    flex: 1,
  },
  itemCostoInline: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0D9488',
  },
  badgeCobradoPill: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  badgeCobradoPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#15803D',
  },
  detalleSubText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
    marginLeft: 12,
    marginTop: 2,
  },
  detalleComentarioText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#D97706',
    marginLeft: 12,
    marginTop: 2,
  },
  comandaFooterActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  btnImprimirTicket: {
    flex: 1,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    borderRadius: 12,
    paddingHorizontal: 10,
  },
  btnImprimirTicketText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F766E',
  },
});
