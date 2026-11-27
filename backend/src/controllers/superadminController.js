const db = require('../config/db');
const bcrypt = require('bcryptjs');

// GET /api/superadmin/dashboard-stats?desde=YYYY-MM-DD&hasta=YYYY-MM-DD
const getDashboardStats = async (req, res) => {
  const { desde, hasta } = req.query;

  try {
    let whereClause = `WHERE ap.estado = 4`;
    const queryParams = [];

    if (desde) {
      whereClause += ` AND p.fecha_pedido >= ?`;
      queryParams.push(`${desde} 00:00:00`);
    }
    if (hasta) {
      whereClause += ` AND p.fecha_pedido <= ?`;
      queryParams.push(`${hasta} 23:59:59`);
    }

    // 1. Totales generales
    const [totalesRows] = await db.query(
      `SELECT 
        COUNT(DISTINCT p.num_orden) as total_comandas,
        SUM(ap.costo) as total_ventas,
        SUM(CASE WHEN LOWER(COALESCE(ap.metodo_pago, 'efectivo')) = 'efectivo' THEN ap.costo ELSE 0 END) as total_efectivo,
        SUM(CASE WHEN LOWER(COALESCE(ap.metodo_pago, 'efectivo')) = 'tarjeta' THEN ap.costo ELSE 0 END) as total_tarjeta,
        SUM(CASE WHEN LOWER(COALESCE(ap.metodo_pago, 'efectivo')) = 'transferencia' THEN ap.costo ELSE 0 END) as total_transferencia
       FROM alimentos_pedidos ap
       INNER JOIN pedidos p ON ap.num_orden = p.num_orden
       ${whereClause}`,
      queryParams
    );

    const totalComandas = Number(totalesRows[0]?.total_comandas) || 0;
    const totalVentas = Number(totalesRows[0]?.total_ventas) || 0;
    let totalEfectivo = Number(totalesRows[0]?.total_efectivo) || 0;
    let totalTarjeta = Number(totalesRows[0]?.total_tarjeta) || 0;
    let totalTransferencia = Number(totalesRows[0]?.total_transferencia) || 0;

    // Obtener desglose de métodos de pago desde pagos para precisión exacta con cobros mixtos
    try {
      let wherePagos = `WHERE 1=1`;
      const pagosParams = [];
      if (desde) {
        wherePagos += ` AND p.fecha_pedido >= ?`;
        pagosParams.push(`${desde} 00:00:00`);
      }
      if (hasta) {
        wherePagos += ` AND p.fecha_pedido <= ?`;
        pagosParams.push(`${hasta} 23:59:59`);
      }

      const [pagosTotals] = await db.query(
        `SELECT 
          COALESCE(SUM(CASE WHEN LOWER(pg.metodo_pago) = 'efectivo' THEN pg.monto ELSE 0 END), 0) as total_efectivo,
          COALESCE(SUM(CASE WHEN LOWER(pg.metodo_pago) = 'tarjeta' THEN pg.monto ELSE 0 END), 0) as total_tarjeta,
          COALESCE(SUM(CASE WHEN LOWER(pg.metodo_pago) = 'transferencia' THEN pg.monto ELSE 0 END), 0) as total_transferencia,
          COUNT(pg.id) as total_pagos
         FROM pagos pg
         INNER JOIN pedidos p ON pg.num_orden = p.num_orden
         ${wherePagos}`,
        pagosParams
      );

      if (pagosTotals.length > 0 && Number(pagosTotals[0].total_pagos) > 0) {
        totalEfectivo = Number(pagosTotals[0].total_efectivo) || 0;
        totalTarjeta = Number(pagosTotals[0].total_tarjeta) || 0;
        totalTransferencia = Number(pagosTotals[0].total_transferencia) || 0;
      }
    } catch (pErr) {}

    // 2. Platillos más vendidos (incluyendo entradas y guarniciones enviadas solas sin alimento principal)
    const [catalogoRows] = await db.query(`SELECT id, nombre, tipo, precio FROM alimentos`);
    const limpiarNombre = (str = '') =>
      String(str || '')
        .replace(/-(barra|comal|cocina|bar)$/i, '')
        .replace(/^\d+x\s*/i, '')
        .trim();

    const catalogoPorId = new Map();
    const catalogoPorNombre = new Map();
    catalogoRows.forEach((a) => {
      catalogoPorId.set(Number(a.id), a);
      const nomLimpio = limpiarNombre(a.nombre).toLowerCase();
      if (nomLimpio) {
        catalogoPorNombre.set(nomLimpio, a);
      }
    });

    const [pedidosItemsRows] = await db.query(
      `SELECT 
         ap.id_alimento,
         ap.alimento,
         ap.entrada,
         ap.guarnicion1,
         ap.guarnicion2,
         ap.bebida,
         ap.costo
       FROM alimentos_pedidos ap
       INNER JOIN pedidos p ON ap.num_orden = p.num_orden
       ${whereClause}`,
      queryParams
    );

    const rankingMap = {};
    const registrarEnRanking = (idAlim, nombreRaw, tipoFallback, cantidadAdd, montoAdd) => {
      const cleanNombre = limpiarNombre(nombreRaw);
      if (!cleanNombre) return;

      let catItem = idAlim ? catalogoPorId.get(Number(idAlim)) : null;
      if (!catItem) {
        catItem = catalogoPorNombre.get(cleanNombre.toLowerCase()) || null;
      }

      const idFinal = catItem ? catItem.id : (idAlim || null);
      const nombreFinal = catItem ? limpiarNombre(catItem.nombre) : cleanNombre;
      const tipoFinal = catItem && catItem.tipo ? catItem.tipo : (tipoFallback || 'Otro');
      const mapKey = idFinal ? `id_${idFinal}` : `nom_${nombreFinal.toLowerCase()}_${tipoFinal.toLowerCase()}`;

      if (!rankingMap[mapKey]) {
        rankingMap[mapKey] = {
          id_alimento: idFinal,
          alimento: nombreFinal,
          cantidad: 0,
          total: 0,
          tipo: tipoFinal,
        };
      }
      rankingMap[mapKey].cantidad += Number(cantidadAdd) || 1;
      rankingMap[mapKey].total += Number(montoAdd) || 0;
    };

    pedidosItemsRows.forEach((row) => {
      const costoRow = Number(row.costo) || 0;
      const tieneAlimentoPrincipal = Boolean(row.alimento && limpiarNombre(row.alimento));

      if (tieneAlimentoPrincipal) {
        registrarEnRanking(row.id_alimento, row.alimento, 'Comida', 1, costoRow);
      } else {
        // Comanda enviada sin alimento principal (solo entrada, solo guarnición o solo bebida)
        const sueltos = [];
        if (row.entrada && limpiarNombre(row.entrada)) {
          sueltos.push({ nombre: row.entrada, tipoDefault: 'Entrada' });
        }
        if (row.guarnicion1 && limpiarNombre(row.guarnicion1)) {
          sueltos.push({ nombre: row.guarnicion1, tipoDefault: 'Guarniciones' });
        }
        if (row.guarnicion2 && limpiarNombre(row.guarnicion2)) {
          sueltos.push({ nombre: row.guarnicion2, tipoDefault: 'Guarniciones' });
        }
        if (row.bebida && limpiarNombre(row.bebida)) {
          sueltos.push({ nombre: row.bebida, tipoDefault: 'Bebida' });
        }

        if (sueltos.length === 1) {
          registrarEnRanking(null, sueltos[0].nombre, sueltos[0].tipoDefault, 1, costoRow);
        } else if (sueltos.length > 1) {
          const preciosCat = sueltos.map((s) => {
            const c = catalogoPorNombre.get(limpiarNombre(s.nombre).toLowerCase());
            return c && Number(c.precio) > 0 ? Number(c.precio) : 1;
          });
          const sumaPreciosBase = preciosCat.reduce((acc, v) => acc + v, 0) || sueltos.length;

          sueltos.forEach((s, idx) => {
            const proporcion = costoRow * (preciosCat[idx] / sumaPreciosBase);
            registrarEnRanking(null, s.nombre, s.tipoDefault, 1, proporcion);
          });
        }
      }
    });

    const rankingPlatillos = Object.values(rankingMap).sort((a, b) => b.cantidad - a.cantidad || b.total - a.total);
    const top5Platillos = rankingPlatillos.slice(0, 5);
    const platilloMasVendido = top5Platillos[0] || { alimento: 'N/A', cantidad: 0, total: 0, tipo: 'Otro' };

    // 3. Ventas agrupadas por día
    const [ventasPorDiaRows] = await db.query(
      `SELECT 
        DATE_FORMAT(p.fecha_pedido, '%Y-%m-%d') as fecha,
        SUM(ap.costo) as total,
        SUM(CASE WHEN LOWER(COALESCE(ap.metodo_pago, 'efectivo')) = 'efectivo' THEN ap.costo ELSE 0 END) as efectivo,
        SUM(CASE WHEN LOWER(COALESCE(ap.metodo_pago, 'efectivo')) = 'tarjeta' THEN ap.costo ELSE 0 END) as tarjeta,
        SUM(CASE WHEN LOWER(COALESCE(ap.metodo_pago, 'efectivo')) = 'transferencia' THEN ap.costo ELSE 0 END) as transferencia
       FROM alimentos_pedidos ap
       INNER JOIN pedidos p ON ap.num_orden = p.num_orden
       ${whereClause}
       GROUP BY DATE_FORMAT(p.fecha_pedido, '%Y-%m-%d')
       ORDER BY fecha DESC`,
      queryParams
    );

    return res.json({
      total_comandas: totalComandas,
      total_ventas: totalVentas,
      total_efectivo: totalEfectivo,
      total_tarjeta: totalTarjeta,
      total_transferencia: totalTransferencia,
      platillo_mas_vendido: platilloMasVendido,
      platillos_mas_vendidos: top5Platillos,
      platillos_ranking: rankingPlatillos,
      ventas_por_dia: ventasPorDiaRows,
    });
  } catch (error) {
    console.error('Error al obtener estadísticas de superadmin:', error);
    return res.status(500).json({ error: 'Error al consultar estadísticas del dashboard' });
  }
};

// GET /api/superadmin/cortes?desde=YYYY-MM-DD&hasta=YYYY-MM-DD
const getCortesHistorial = async (req, res) => {
  const { desde, hasta } = req.query;

  try {
    let whereClause = `WHERE 1=1`;
    const queryParams = [];

    if (desde) {
      whereClause += ` AND c.hora_inicio >= ?`;
      queryParams.push(`${desde} 00:00:00`);
    }
    if (hasta) {
      whereClause += ` AND c.hora_inicio <= ?`;
      queryParams.push(`${hasta} 23:59:59`);
    }

    const [cortesRows] = await db.query(
      `SELECT c.*, u.nombre as cuenta_nombre
       FROM cortes c
       LEFT JOIN cuentas u ON c.cuenta = u.id
       ${whereClause}
       ORDER BY c.id DESC`,
      queryParams
    );

    // Calcular totales desglosados para cada corte
    const cortesProcesados = await Promise.all(
      cortesRows.map(async (corte) => {
        let totalVentas = 0;
        let totalEfectivo = 0;
        let totalTarjeta = 0;
        let totalTransferencia = 0;

        try {
          const [pagosRows] = await db.query(
            `SELECT 
              COALESCE(SUM(monto), 0) as total_ventas,
              COALESCE(SUM(CASE WHEN LOWER(metodo_pago) = 'efectivo' THEN monto ELSE 0 END), 0) as total_efectivo,
              COALESCE(SUM(CASE WHEN LOWER(metodo_pago) = 'tarjeta' THEN monto ELSE 0 END), 0) as total_tarjeta,
              COALESCE(SUM(CASE WHEN LOWER(metodo_pago) = 'transferencia' THEN monto ELSE 0 END), 0) as total_transferencia,
              COUNT(*) as total_pagos
             FROM pagos
             WHERE corte_id = ?`,
            [corte.id]
          );

          if (pagosRows.length > 0 && Number(pagosRows[0].total_pagos) > 0) {
            totalVentas = Number(pagosRows[0].total_ventas) || 0;
            totalEfectivo = Number(pagosRows[0].total_efectivo) || 0;
            totalTarjeta = Number(pagosRows[0].total_tarjeta) || 0;
            totalTransferencia = Number(pagosRows[0].total_transferencia) || 0;
          } else {
            const [vRows] = await db.query(
              `SELECT 
                SUM(ap.costo) as total_ventas,
                SUM(CASE WHEN LOWER(COALESCE(ap.metodo_pago, 'efectivo')) = 'efectivo' THEN ap.costo ELSE 0 END) as total_efectivo,
                SUM(CASE WHEN LOWER(COALESCE(ap.metodo_pago, 'efectivo')) = 'tarjeta' THEN ap.costo ELSE 0 END) as total_tarjeta,
                SUM(CASE WHEN LOWER(COALESCE(ap.metodo_pago, 'efectivo')) = 'transferencia' THEN ap.costo ELSE 0 END) as total_transferencia
               FROM alimentos_pedidos ap
               INNER JOIN pedidos p ON ap.num_orden = p.num_orden
               WHERE p.corte = ? AND ap.estado = 4`,
              [corte.id]
            );
            if (vRows.length > 0) {
              totalVentas = Number(vRows[0].total_ventas) || 0;
              totalEfectivo = Number(vRows[0].total_efectivo) || 0;
              totalTarjeta = Number(vRows[0].total_tarjeta) || 0;
              totalTransferencia = Number(vRows[0].total_transferencia) || 0;
            }
          }
        } catch (e) {}

        let totalIngresos = 0;
        let ingresosList = [];
        try {
          const [iRows] = await db.query(
            `SELECT * FROM ingresos WHERE corte_id = ? ORDER BY id DESC`,
            [corte.id]
          );
          ingresosList = iRows.map(r => {
            const m = Number(r.total_ingreso) > 0 ? Number(r.total_ingreso) : (Number(r.monto) > 0 ? Number(r.monto) : Number(r.total || 0));
            return {
              id: r.id,
              monto: m,
              total_ingreso: m,
              concepto: r.concepto || '',
              fecha: r.fecha
            };
          });
          totalIngresos = ingresosList.reduce((sum, item) => sum + item.monto, 0);
        } catch (e) {}

        let totalEgresos = 0;
        let egresosList = [];
        try {
          const [eRows] = await db.query(
            `SELECT * FROM egresos WHERE corte_id = ? ORDER BY id DESC`,
            [corte.id]
          );
          egresosList = eRows.map(r => {
            const valEg = Number(r.total_egreso || 0);
            const valIng = Number(r.total_ingreso || 0);
            const valMonto = Number(r.monto || 0);
            const valTotal = Number(r.total || 0);
            const m = valEg > 0 ? valEg : (valIng > 0 ? valIng : (valMonto > 0 ? valMonto : valTotal));
            return {
              id: r.id,
              monto: m,
              total_egreso: m,
              total_ingreso: m,
              concepto: r.concepto || '',
              fecha: r.fecha
            };
          });
          totalEgresos = egresosList.reduce((sum, item) => sum + item.monto, 0);
        } catch (e) {}

        const dineroInicial = Number(corte.dinero_inicial) || 0;
        const cajaEsperada = dineroInicial + totalEfectivo + totalIngresos - totalEgresos;

        return {
          ...corte,
          dinero_inicial: dineroInicial,
          total_ventas: totalVentas,
          total_efectivo: totalEfectivo,
          total_tarjeta: totalTarjeta,
          total_transferencia: totalTransferencia,
          total_ingresos: totalIngresos,
          total_egresos: totalEgresos,
          ingresos: ingresosList,
          egresos: egresosList,
          caja_esperada: cajaEsperada,
        };
      })
    );

    return res.json({ cortes: cortesProcesados });
  } catch (error) {
    console.error('Error al obtener cortes de superadmin:', error);
    return res.status(500).json({ error: 'Error al consultar historial de cortes' });
  }
};

// GET /api/superadmin/cuentas
const getCuentas = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT id, nombre, tipo, COALESCE(estado, 1) as estado, COALESCE(bloqueo, 0) as bloqueo FROM cuentas ORDER BY id ASC`
    );
    return res.json({ cuentas: rows });
  } catch (error) {
    console.error('Error al obtener cuentas:', error);
    return res.status(500).json({ error: 'Error al consultar lista de cuentas' });
  }
};

// POST /api/superadmin/cuentas
const crearCuenta = async (req, res) => {
  const { nombre, contrasena, tipo } = req.body;

  if (!nombre || !nombre.trim()) {
    return res.status(400).json({ error: 'Falta ingresar el nombre de usuario para la cuenta.' });
  }
  if (!contrasena || !contrasena.trim()) {
    return res.status(400).json({ error: 'Falta ingresar la contraseña para la cuenta.' });
  }
  if (!tipo) {
    return res.status(400).json({ error: 'Falta seleccionar el tipo/rol de usuario para la cuenta.' });
  }

  try {
    const [existente] = await db.query('SELECT id FROM cuentas WHERE nombre = ?', [nombre.trim()]);
    if (existente.length > 0) {
      return res.status(400).json({ error: 'El nombre de usuario ya existe' });
    }

    const hashPassword = await bcrypt.hash(contrasena, 10);

    const [result] = await db.query(
      'INSERT INTO cuentas (nombre, contrasena, tipo) VALUES (?, ?, ?)',
      [nombre.trim(), hashPassword, tipo]
    );

    return res.status(201).json({
      ok: true,
      mensaje: 'Cuenta creada exitosamente',
      id: result.insertId,
    });
  } catch (error) {
    console.error('Error al crear cuenta:', error);
    return res.status(500).json({ error: 'Error al registrar la nueva cuenta' });
  }
};

// PUT /api/superadmin/cuentas/:id
const editarCuenta = async (req, res) => {
  const { id } = req.params;
  const { nombre, contrasena, tipo, estado, bloqueo } = req.body;

  try {
    const [rows] = await db.query('SELECT * FROM cuentas WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Cuenta no encontrada' });
    }

    if (nombre && nombre.trim()) {
      await db.query('UPDATE cuentas SET nombre = ? WHERE id = ?', [nombre.trim(), id]);
    }
    if (tipo) {
      await db.query('UPDATE cuentas SET tipo = ? WHERE id = ?', [tipo, id]);
    }
    if (contrasena && contrasena.trim()) {
      const hashPassword = await bcrypt.hash(contrasena.trim(), 10);
      await db.query('UPDATE cuentas SET contrasena = ? WHERE id = ?', [hashPassword, id]);
    }
    if (estado !== undefined) {
      await db.query('UPDATE cuentas SET estado = ? WHERE id = ?', [estado ? 1 : 0, id]);
    }
    if (bloqueo !== undefined) {
      await db.query('UPDATE cuentas SET bloqueo = ? WHERE id = ?', [bloqueo ? 1 : 0, id]);
    }

    return res.json({ ok: true, mensaje: 'Cuenta actualizada exitosamente' });
  } catch (error) {
    console.error('Error al actualizar cuenta:', error);
    return res.status(500).json({ error: 'Error al actualizar la cuenta' });
  }
};

// DELETE /api/superadmin/cuentas/:id
const eliminarCuenta = async (req, res) => {
  const { id } = req.params;

  try {
    await db.query('DELETE FROM cuentas WHERE id = ?', [id]);
    return res.json({ ok: true, mensaje: 'Cuenta eliminada exitosamente' });
  } catch (error) {
    console.error('Error al eliminar cuenta:', error);
    return res.status(500).json({ error: 'Error al eliminar la cuenta' });
  }
};

// GET /api/superadmin/historial-ventas?desde=YYYY-MM-DD&hasta=YYYY-MM-DD
const getHistorialVentasSuperadmin = async (req, res) => {
  const { desde, hasta } = req.query;

  try {
    let whereClause = `WHERE ap.estado IN (2, 3, 4)`;
    const queryParams = [];

    if (desde) {
      whereClause += ` AND p.fecha_pedido >= ?`;
      queryParams.push(`${desde} 00:00:00`);
    }
    if (hasta) {
      whereClause += ` AND p.fecha_pedido <= ?`;
      queryParams.push(`${hasta} 23:59:59`);
    }

    const [rows] = await db.query(
      `SELECT ap.id, ap.alimento, ap.costo, ap.guarnicion1, ap.guarnicion2, ap.entrada, ap.bebida, ap.guiso, ap.extras, ap.comentarios, ap.estado, ap.num_orden, ap.metodo_pago,
              p.num_mesa, p.fecha_pedido, p.corte, COALESCE(c.nombre, c2.nombre, 'Mesero') as mesero
       FROM alimentos_pedidos ap
       INNER JOIN pedidos p ON ap.num_orden = p.num_orden
       LEFT JOIN cuentas c ON ap.cuenta = c.id
       LEFT JOIN cuentas c2 ON p.cuenta = c2.id
       ${whereClause}
       ORDER BY ap.id DESC`,
      queryParams
    );

    return res.json({ items: rows });
  } catch (error) {
    console.error('Error al consultar historial de ventas superadmin:', error);
    return res.status(500).json({ error: 'Error al consultar historial de ventas' });
  }
};

module.exports = {
  getDashboardStats,
  getCortesHistorial,
  getCuentas,
  crearCuenta,
  editarCuenta,
  eliminarCuenta,
  getHistorialVentasSuperadmin,
};
