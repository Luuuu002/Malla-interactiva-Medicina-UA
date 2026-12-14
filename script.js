const firebaseConfig = {
  apiKey: "AIzaSyDBGUDhaL8C5wbKUy5uRrXBWmo7BLSX7hc",
  authDomain: "malla-interactiva-medicina-ua.firebaseapp.com",
  projectId: "malla-interactiva-medicina-ua",
  storageBucket: "malla-interactiva-medicina-ua.firebasestorage.app",
  messagingSenderId: "744908706041",
  appId: "1:744908706041:web:aca3de2275b7aa23f3d228",
  measurementId: "G-VQSD46KWRK"
};

let asignaturas = [];
let estados = {};
let usuarioActual = null;
let datosCargados = false;
let modoAuth = "login";
let timeoutGuardadoNube = null;
let generacionCarga = 0;
let authLista = false;
let auth = null;
let db = null;
let firebaseDisponible = false;

function configurarFirebase() {
  const configuracionValida =
    Object.values(firebaseConfig).every(
      (valor) => valor && !String(valor).startsWith("TU_")
    ) && typeof window.firebase !== "undefined";

  if (!configuracionValida) return false;

  try {
    firebase.initializeApp(firebaseConfig);
    auth = firebase.auth();
    db = firebase.firestore();
    return true;
  } catch (error) {
    console.error("No se pudo iniciar Firebase:", error);
    return false;
  }
}

firebaseDisponible = configurarFirebase();

// --------------------------------------------------
// CONTROL DE VISIBILIDAD
// --------------------------------------------------

function actualizarUIAuth(mostrarMalla = false) {
  const modal = document.getElementById("auth-modal");
  const contenido = document.getElementById("contenido-malla");

  if (contenido) {
    contenido.style.display =
      usuarioActual && mostrarMalla ? "block" : "none";
  }

  if (modal) {
    modal.style.display =
      usuarioActual && mostrarMalla ? "none" : "flex";
  }
}

actualizarUIAuth(false);

// --------------------------------------------------
// CARGAR ASIGNATURAS
// --------------------------------------------------

async function obtenerDatosAsignaturas() {
  const candidatos = ["datos.json", "data.json"];

  for (const archivo of candidatos) {
    try {
      const respuesta = await fetch(archivo);
      if (respuesta.ok) {
        return await respuesta.json();
      }
    } catch (error) {
      // Intenta con el siguiente archivo candidato
    }
  }

  throw new Error("No se pudo cargar datos.json ni data.json");
}

async function iniciarMalla() {
  try {
    const datos = await obtenerDatosAsignaturas();
    asignaturas = Array.isArray(datos) ? datos : datos.asignaturas;

    if (!Array.isArray(asignaturas)) {
      throw new Error("El formato del JSON no contiene asignaturas");
    }

    datosCargados = true;

    if (!firebaseDisponible) {
      mostrarErrorAuth(
        "El acceso requiere configurar Firebase. Revisa los datos de tu proyecto en script.js y habilita correo/contraseña en Firebase."
      );
      return;
    }

    if (authLista && usuarioActual) {
      const miGeneracion = generacionCarga;
      const cargado = await cargarEstadosGuardados(miGeneracion);

      if (cargado && miGeneracion === generacionCarga) {
        renderMalla();
        actualizarUIAuth(true);
      }
    }
  } catch (error) {
    console.error("Error al iniciar la malla:", error);
    mostrarErrorAuth("No se pudo cargar la malla. Intenta nuevamente.");
  }
}

// --------------------------------------------------
// DETECTAR INICIO Y CIERRE DE SESIÓN
// --------------------------------------------------

if (firebaseDisponible) {
  auth.onAuthStateChanged(async (user) => {
    usuarioActual = user;
    authLista = true;

    const miGeneracion = ++generacionCarga;

    clearTimeout(timeoutGuardadoNube);
    actualizarUIAuth(false);

    if (!user) {
      inicializarEstados();
      mostrarErrorAuth("");

      const contenedor = document.getElementById("malla-container");
      if (contenedor) contenedor.innerHTML = "";

      return;
    }

    if (!datosCargados) return;

    mostrarErrorAuth("");
    const cargado = await cargarEstadosGuardados(miGeneracion);

    if (
      cargado &&
      miGeneracion === generacionCarga &&
      usuarioActual?.uid === user.uid
    ) {
      renderMalla();
      actualizarUIAuth(true);
    }
  });
}

// --------------------------------------------------
// ESTADOS INICIALES
// --------------------------------------------------

function inicializarEstados() {
  estados = {};

  asignaturas.forEach((asignatura) => {
    estados[asignatura.id] = {
      completado: false,
      nota: ""
    };
  });
}

// --------------------------------------------------
// CARGAR PROGRESO DEL USUARIO
// --------------------------------------------------

async function cargarEstadosGuardados(generacion = generacionCarga) {
  inicializarEstados();

  const usuario = usuarioActual;

  if (!usuario) return false;

  try {
    const referencia = db.collection("usuarios").doc(usuario.uid);
    const documento = await referencia.get();

    if (
      generacion !== generacionCarga ||
      usuarioActual?.uid !== usuario.uid
    ) {
      return false;
    }

    if (documento.exists && documento.data()?.estadoMalla) {
      const estadosGuardados = documento.data().estadoMalla;

      Object.keys(estados).forEach((id) => {
        if (estadosGuardados[id]) {
          estados[id] = {
            completado: estadosGuardados[id].completado === true,
            nota: estadosGuardados[id].nota ?? ""
          };
        }
      });

      return true;
    }

    const referenciaAntigua = db.collection("progresoMalla").doc(usuario.uid);
    const documentoAntiguo = await referenciaAntigua.get();

    if (
      generacion !== generacionCarga ||
      usuarioActual?.uid !== usuario.uid
    ) {
      return false;
    }

    if (documentoAntiguo.exists && documentoAntiguo.data()?.estados) {
      const estadosAntiguos = documentoAntiguo.data().estados;

      Object.keys(estados).forEach((id) => {
        if (estadosAntiguos[id]) {
          estados[id] = {
            completado: estadosAntiguos[id].completado === true,
            nota: estadosAntiguos[id].nota ?? ""
          };
        }
      });

      await referencia.set(
        {
          estadoMalla: estados,
          actualizado: firebase.firestore.FieldValue.serverTimestamp()
        },
        { merge: true }
      );

      if (
        generacion !== generacionCarga ||
        usuarioActual?.uid !== usuario.uid
      ) {
        return false;
      }
    }

    return true;
  } catch (error) {
    console.error("Error al cargar el progreso:", error);
    mostrarErrorAuth(
      "No se pudo cargar tu progreso. Recarga la página e inténtalo nuevamente."
    );
    return false;
  }
}

// --------------------------------------------------
// GUARDAR PROGRESO EN FIREBASE
// --------------------------------------------------

function guardarEstado() {
  if (!firebaseDisponible || !usuarioActual) return;

  clearTimeout(timeoutGuardadoNube);

  const uid = usuarioActual.uid;
  const miGeneracion = generacionCarga;

  const estadosParaGuardar = JSON.parse(JSON.stringify(estados));

  timeoutGuardadoNube = setTimeout(async () => {
    if (
      !usuarioActual ||
      usuarioActual.uid !== uid ||
      miGeneracion !== generacionCarga
    ) {
      return;
    }

    try {
      await db
        .collection("usuarios")
        .doc(uid)
        .set(
          {
            estadoMalla: estadosParaGuardar,
            actualizado: firebase.firestore.FieldValue.serverTimestamp()
          },
          { merge: true }
        );
    } catch (error) {
      console.error("Error al guardar el progreso:", error);
      alert(
        "No se pudo guardar tu progreso en la nube. Comprueba tu conexión e inténtalo nuevamente."
      );
    }
  }, 300);
}

// --------------------------------------------------
// INICIAR SESIÓN CON GOOGLE
// --------------------------------------------------

async function loginConGoogle() {
  if (!firebaseDisponible) {
    mostrarErrorAuth(
      "El acceso no está configurado. Contacta con la administradora."
    );
    return;
  }

  const proveedor = new firebase.auth.GoogleAuthProvider();

  try {
    await auth.signInWithPopup(proveedor);
  } catch (error) {
    mostrarErrorAuth(mensajeErrorFirebase(error));
  }
}

// --------------------------------------------------
// INICIAR SESIÓN O REGISTRARSE CON CORREO
// --------------------------------------------------

async function manejarAuthCorreo(event) {
  event.preventDefault();

  if (!firebaseDisponible) {
    mostrarErrorAuth(
      "El acceso requiere configurar Firebase y habilitar correo/contraseña."
    );
    return;
  }

  const email = document.getElementById("auth-email").value.trim();
  const password = document.getElementById("auth-password").value;

  try {
    if (modoAuth === "register") {
      await auth.createUserWithEmailAndPassword(email, password);
    } else {
      await auth.signInWithEmailAndPassword(email, password);
    }
  } catch (error) {
    mostrarErrorAuth(mensajeErrorFirebase(error));
  }
}

async function cerrarSesion() {
  if (!auth || !usuarioActual) return;

  try {
    await auth.signOut();
  } catch (error) {
    console.error("Error al cerrar sesión:", error);
    mostrarErrorAuth("No se pudo cerrar la sesión. Inténtalo nuevamente.");
  }
}

function mensajeErrorFirebase(error) {
  const mensajes = {
    "auth/email-already-in-use": "Ya existe una cuenta con ese correo.",
    "auth/invalid-email": "El correo electrónico no es válido.",
    "auth/invalid-credential": "El correo o la contraseña son incorrectos.",
    "auth/user-not-found": "No existe una cuenta con ese correo.",
    "auth/wrong-password": "La contraseña es incorrecta.",
    "auth/weak-password": "La contraseña debe tener al menos 6 caracteres.",
    "auth/too-many-requests":
      "Demasiados intentos. Espera un momento e inténtalo nuevamente.",
    "auth/network-request-failed":
      "No se pudo conectar. Comprueba tu conexión e inténtalo nuevamente.",
    "auth/popup-closed-by-user": "Se cerró la ventana de inicio de sesión."
  };

  return (
    mensajes[error.code] ||
    "No se pudo completar el acceso. Inténtalo nuevamente."
  );
}

// --------------------------------------------------
// MOSTRAR ERRORES DE AUTENTICACIÓN
// --------------------------------------------------

function mostrarErrorAuth(mensaje) {
  const elemento = document.getElementById("auth-error");

  if (elemento) {
    elemento.textContent = mensaje;
  }
}

// --------------------------------------------------
// HELPERS DE FORMATO Y RAMOS ANUALES
// --------------------------------------------------

function obtenerAreaFormacion(asignatura) {
  return (
    asignatura.areaFormacion ||
    asignatura.area ||
    asignatura.formacion ||
    asignatura.categoria ||
    ""
  );
}

function esMedicinaInterna(asignatura) {
  const nombre = String(asignatura.nombre || "").toLowerCase().trim();
  const id = String(asignatura.id || "").toLowerCase();
  return (
    asignatura.medInterna === true ||
    nombre === "medicina interna" ||
    id.includes("medicina-interna") ||
    id.includes("medicina_interna")
  );
}

function esInternado(asignatura) {
  const nombre = String(asignatura.nombre || "").toLowerCase().trim();
  const id = String(asignatura.id || "").toLowerCase();
  return (
    asignatura.internado === true ||
    nombre.startsWith("internado") ||
    id.includes("internado")
  );
}

function esRamoAnual(asignatura) {
  const sem = Array.isArray(asignatura.semestre)
    ? asignatura.semestre[0]
    : asignatura.semestre;

  return (
    asignatura.anual === true ||
    esMedicinaInterna(asignatura) ||
    esInternado(asignatura) ||
    sem === 5 ||
    sem === 11 ||
    sem === 13
  );
}

function tieneNotaValida(notaValor) {
  if (notaValor === undefined || notaValor === null || String(notaValor).trim() === "") {
    return false;
  }
  const num = parseFloat(notaValor);
  return !isNaN(num) && num >= 1 && num <= 7;
}

function formatearNota(notaValor) {
  const num = parseFloat(notaValor);
  if (isNaN(num)) return "";
  return num.toFixed(1);
}

// --------------------------------------------------
// RENDERIZAR LA MALLA CURRICULAR
// --------------------------------------------------

function renderMalla() {
  const contenedor = document.getElementById("malla-container");

  if (!contenedor) return;

  contenedor.innerHTML = "";

  const anios = {};

  asignaturas.forEach((asignatura) => {
    const semInicial = Array.isArray(asignatura.semestre)
      ? asignatura.semestre[0]
      : asignatura.semestre;
    const anio = Math.ceil(semInicial / 2);

    if (!anios[anio]) {
      anios[anio] = {};
    }

    if (!anios[anio][semInicial]) {
      anios[anio][semInicial] = [];
    }

    anios[anio][semInicial].push(asignatura);
  });

  Object.keys(anios)
    .sort((a, b) => Number(a) - Number(b))
    .forEach((anio) => {
      const columnaAnio = document.createElement("div");
      columnaAnio.className = `anio anio${anio}`;

      const tituloAnio = document.createElement("h2");
      tituloAnio.textContent = `Año ${anio}`;
      columnaAnio.appendChild(tituloAnio);

      const gridSemestres = document.createElement("div");
      gridSemestres.className = "grid-anio";

      // Asegura que los dos semestres de cada año existan en orden
      const primerSemestre = (Number(anio) - 1) * 2 + 1;
      const segundoSemestre = primerSemestre + 1;
      const semestresDelAnio = [primerSemestre, segundoSemestre].filter(
        (s) => anios[anio][s]
      );

      semestresDelAnio.forEach((semestre) => {
        const columnaSemestre = document.createElement("div");
        columnaSemestre.className = "semestre";

        const tituloSemestre = document.createElement("h3");
        tituloSemestre.textContent = `Semestre ${semestre}`;
        columnaSemestre.appendChild(tituloSemestre);

        const listaAsignaturas = document.createElement("div");
        listaAsignaturas.className = "grid-asignaturas";

        anios[anio][semestre].forEach((asignatura) => {
          const estado = estados[asignatura.id] || {
            completado: false,
            nota: ""
          };

          const bloqueado = tienePrerrequisitoNoCompletado(asignatura);
          const areaTexto = obtenerAreaFormacion(asignatura);
          const mostrarNota = estado.completado && tieneNotaValida(estado.nota);

          const tarjeta = document.createElement("div");
          tarjeta.className = "asignatura";

          if (esMedicinaInterna(asignatura)) {
            tarjeta.classList.add("med-interna", "anual");
          } else if (esInternado(asignatura)) {
            tarjeta.classList.add("internado", "anual");
          } else if (esRamoAnual(asignatura)) {
            tarjeta.classList.add("anual");
          }

          if (estado.completado) {
            tarjeta.classList.add("completado");
          } else if (bloqueado) {
            tarjeta.classList.add("bloqueado");
          } else {
            tarjeta.classList.add("cursando");
          }

          tarjeta.innerHTML = `
            <h4>${asignatura.nombre}</h4>
            ${areaTexto ? `<small>${areaTexto}</small>` : ""}
            ${
              mostrarNota
                ? `<div class="nota-mostrada">Nota: ${formatearNota(estado.nota)}</div>`
                : ""
            }
            <input
              class="nota"
              type="number"
              min="1"
              max="7"
              step="0.1"
              placeholder="Nota (1.0-7.0)"
              value="${estado.nota || ""}"
            />
          `;

          const inputNota = tarjeta.querySelector(".nota");

          if (!bloqueado) {
            tarjeta.addEventListener("click", (event) => {
              if (event.target === inputNota) return;

              // Si ya está completado, al tocarlo se desmarca para poder re-editar si se desea
              if (estado.completado) {
                estados[asignatura.id].completado = false;
                guardarEstado();
                renderMalla();
                return;
              }

              // Si aún no está completado, pide/valida nota entre 1.0 y 7.0 para aprobar
              if (!tieneNotaValida(estados[asignatura.id].nota)) {
                inputNota.classList.add("visible");
                inputNota.focus();
                return;
              }

              estados[asignatura.id].completado = true;
              guardarEstado();
              renderMalla();
            });

            inputNota.addEventListener("click", (event) => {
              event.stopPropagation();
            });

            inputNota.addEventListener("keydown", (event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                if (tieneNotaValida(inputNota.value)) {
                  estados[asignatura.id].nota = formatearNota(inputNota.value);
                  estados[asignatura.id].completado = true;
                  guardarEstado();
                  renderMalla();
                } else {
                  alert("Ingresa una nota válida entre 1.0 y 7.0.");
                }
              }
            });

            inputNota.addEventListener("change", () => {
              if (tieneNotaValida(inputNota.value)) {
                estados[asignatura.id].nota = formatearNota(inputNota.value);
                estados[asignatura.id].completado = true;
                guardarEstado();
                renderMalla();
              } else if (String(inputNota.value).trim() !== "") {
                alert("Ingresa una nota válida entre 1.0 y 7.0.");
                inputNota.value = estados[asignatura.id].nota || "";
              }
            });
          }

          listaAsignaturas.appendChild(tarjeta);
        });

        columnaSemestre.appendChild(listaAsignaturas);
        gridSemestres.appendChild(columnaSemestre);
      });

      columnaAnio.appendChild(gridSemestres);
      contenedor.appendChild(columnaAnio);
    });

  actualizarAvance();
}

// --------------------------------------------------
// REVISAR PRERREQUISITOS
// --------------------------------------------------

function tienePrerrequisitoNoCompletado(asignatura) {
  const valorPrerrequisito =
    asignatura.prerrequisitos ?? asignatura.prerrequisito;

  if (!valorPrerrequisito) return false;

  const prerrequisitos = Array.isArray(valorPrerrequisito)
    ? valorPrerrequisito
    : [valorPrerrequisito];

  return prerrequisitos.some((id) => {
    return !estados[id]?.completado;
  });
}

// --------------------------------------------------
// ACTUALIZAR AVANCE Y PROMEDIO
// --------------------------------------------------

function actualizarAvance() {
  const total = asignaturas.length;

  const completadas = Object.values(estados).filter(
    (estado) => estado.completado
  ).length;

  const porcentaje =
    total > 0 ? Math.round((completadas / total) * 100) : 0;

  const textoPorcentaje = document.getElementById("porcentaje");
  const barraProgreso = document.querySelector(".progreso");

  if (textoPorcentaje) {
    textoPorcentaje.textContent = `${porcentaje}%`;
  }

  if (barraProgreso) {
    barraProgreso.style.width = `${porcentaje}%`;
  }

  const notas = Object.values(estados)
    .filter((estado) => estado.completado && tieneNotaValida(estado.nota))
    .map((estado) => parseFloat(estado.nota));

  const promedio =
    notas.length > 0
      ? (notas.reduce((suma, nota) => suma + nota, 0) / notas.length).toFixed(2)
      : "—";

  const elementoPromedio = document.querySelector("#promedio-general span");

  if (elementoPromedio) {
    elementoPromedio.textContent = promedio;
  }
}

// --------------------------------------------------
// REINICIAR PROGRESO
// --------------------------------------------------

function resetearMalla() {
  const confirmar = confirm(
    "¿Estás segura de que quieres reiniciar todo tu progreso?"
  );

  if (!confirmar) return;

  inicializarEstados();
  guardarEstado();
  renderMalla();
}

// --------------------------------------------------
// INICIAR APLICACIÓN
// --------------------------------------------------

iniciarMalla();
