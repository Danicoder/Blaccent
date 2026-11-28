<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  checkSupabaseConnection,
  getCurrentSession,
  getOriginFavorites,
  getPublishedTrips,
  publishTrip,
  saveOriginFavorite,
  renameOriginFavorite,
  deleteOriginFavorite,
  searchTrips,
  acceptEstimate,
  withdrawEstimate as withdrawEstimateAcceptance,
  requestTripSeat,
  getBookingRequests,
  getMyBookings,
  getPassengerNotices,
  markPassengerNoticeRead,
  respondToBooking,
  cancelPassengerBooking,
  cancelBookingByDriver,
  closeBookingLeg,
  undoBookingAbsence,
  getBookingResults,
  getReliabilityIndicator,
  getDetailedHistory,
  getAdminProfile,
  getAdminUsers,
  getAdminTrips,
  getAdminBookings,
  getAdminStats,
  getEstimateConfig,
  updateEstimateConfig,
  setAdminUserRole,
  cancelAdminTrip,
  cancelAdminBooking,
  getLiveLegSessions,
  subscribeLiveLegSessions,
  startLiveLeg,
  updateLiveLegLocation,
  endLiveLeg,
  signOut,
  supabase,
} from '../services/supabase.js'
import { estimateForLeg } from '../services/estimates.js'
import { getRouteDistances } from '../services/routing.js'
import { reverseGeocodeOrigin, searchOriginResults } from '../services/geocoding.js'
import TripMap from '../components/TripMap.vue'

// Magic Link desactivado temporalmente para desarrollo local y despliegues.
const accessEnabled = false
const localDemoMode = import.meta.env.DEV && !accessEnabled
const status = ref('checking')
const session = ref(null)
const tripMessage = ref('')
const fieldErrors = ref({})
const hasPublishedTrip = ref(false)
const searchMessage = ref('')
const publishing = ref(false)
const searching = ref(false)
const calculatingRoute = ref(false)
const searchingOrigins = ref(false)
const resolvingOriginAddress = ref(false)
const originSelectionVersion = ref(0)
const originSuggestions = ref([])
const originMessage = ref('')
const originMessageType = ref('info')
const originFavorites = ref([])
const loadingOriginFavorites = ref(false)
const originFavoritesLoaded = ref(false)
const originFavoritesMessage = ref('')
const favoriteDraftOpen = ref(false)
const favoriteLabelDraft = ref('')
const savingFavorite = ref(false)
const renamingFavoriteId = ref(null)
const favoriteRenameDraft = ref('')
const favoriteActionMessage = ref('')
const searchResults = ref([])
const publishedTrips = ref([])
const publishedTripsMessage = ref('')
const selectedTrip = ref(null)
const selectedLeg = ref('outbound')
const acceptParking = ref(true)
const estimateMessage = ref('')
const acceptEstimateTerms = ref(false)
const estimateAcceptanceSnapshot = ref(null)
const bookingRequests = ref([])
const myBookings = ref([])
const passengerNotices = ref([])
const bookingResults = ref([])
const reliabilityByUserId = ref({})
const detailedHistory = ref(null)
const historyMessage = ref('')
const isAdmin = ref(false)
const adminUsers = ref([])
const adminTrips = ref([])
const adminBookings = ref([])
const adminStats = ref({})
const estimateConfig = ref({
  fare_10_cents: 100,
  fare_20_cents: 200,
  fare_35_cents: 300,
  fare_50_cents: 400,
  fare_over_50_cents: 500,
  parking_leg_cents: 200,
})
const adminEstimateConfig = ref({
  fare_10_euros: 1,
  fare_20_euros: 2,
  fare_35_euros: 3,
  fare_50_euros: 4,
  fare_over_50_euros: 5,
  parking_leg_euros: 2,
})
const adminMessage = ref('')
const bookingRequestsMessage = ref('')
const bookingMessage = ref('')
const liveSessionsByLeg = ref({})
const liveLocationMessage = ref('')
let liveLocationWatchId = null
let liveLocationSubscription = null
let liveLocationRefreshTimer = null
const loadingBookingRequests = ref(false)
const respondingBookingId = ref(null)
const routeResult = ref(null)
const loadingPublishedTrips = ref(false)
const activeTab = ref('search')
const installPromptEvent = ref(null)
const installAvailable = ref(false)
const installMessage = ref('')
const isStandalone = ref(false)
const showIosInstallHint = ref(false)
const publishedPage = ref(1)
const publishedPageSize = 5
const publishedPageCount = computed(() =>
  Math.max(1, Math.ceil(publishedTrips.value.length / publishedPageSize)),
)
const visiblePublishedTrips = computed(() => {
  const start = (publishedPage.value - 1) * publishedPageSize
  return publishedTrips.value.slice(start, start + publishedPageSize)
})
const publishedTripPreview = computed(() => publishedTrips.value.slice(0, 3))
const matchingOriginFavorite = computed(() => {
  const coordinates = form.value.originCoordinates
  if (!coordinates) return null
  return originFavorites.value.find((favorite) =>
    Math.abs(Number(favorite.lat) - coordinates.lat) < 0.00001
    && Math.abs(Number(favorite.lng) - coordinates.lng) < 0.00001)
})
const form = ref({
  origin: '',
  travelDate: '',
  departureTime: '',
  returnTime: '',
  mode: '',
  seats: 3,
  parking: 'panoramis',
  originCoordinates: null,
})
const search = ref({
  origin: '',
  travelDate: '',
})

watch(() => form.value.mode, () => {
  routeResult.value = null
  clearFieldError('mode')
  clearFieldError('departureTime')
  clearFieldError('returnTime')
  clearFieldError('route')
})

watch(selectedLeg, () => {
  acceptEstimateTerms.value = false
  estimateAcceptanceSnapshot.value = null
  estimateMessage.value = ''
})

watch(acceptParking, () => {
  acceptEstimateTerms.value = false
  estimateAcceptanceSnapshot.value = null
  estimateMessage.value = ''
})

function clearFieldError(field) {
  if (!fieldErrors.value[field]) return
  const updatedErrors = { ...fieldErrors.value }
  delete updatedErrors[field]
  fieldErrors.value = updatedErrors
}

async function showFirstFieldError(errors) {
  const firstField = [
    'mode',
    'origin',
    'route',
    'travelDate',
    'departureTime',
    'returnTime',
    'seats',
    'parking',
  ].find((field) => errors[field])
  if (!firstField) return

  const targetId = firstField === 'route' ? 'calculate-route'
    : ({
        mode: 'trip-mode',
        origin: 'origin-address',
        travelDate: 'trip-date',
        departureTime: 'departure-time',
        returnTime: 'return-time',
        seats: 'trip-seats',
        parking: 'trip-parking',
      }[firstField])
  await nextTick()
  const target = document.getElementById(targetId)
  target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  target?.focus()
}

function validateTrip() {
  const errors = {}
  if (!form.value.mode) errors.mode = 'Selecciona la modalidad del viaje.'
  if (!form.value.origin.trim() || !form.value.originCoordinates) {
    errors.origin = 'Selecciona una dirección y marca el punto de origen en el mapa.'
  }
  if (!routeResult.value || routeResult.value.mode !== form.value.mode) {
    errors.route = 'Calcula la distancia para esta modalidad.'
  }
  if (!form.value.travelDate) errors.travelDate = 'Indica la fecha del viaje.'
  if (!form.value.departureTime) errors.departureTime = 'Indica la hora de salida.'
  if (form.value.mode === 'both' && !form.value.returnTime) {
    errors.returnTime = 'Indica la hora de vuelta.'
  }
  const seats = Number(form.value.seats)
  if (!Number.isInteger(seats) || seats < 1 || seats > 8) {
    errors.seats = 'Indica entre 1 y 8 plazas.'
  }
  if (!['panoramis', 'free'].includes(form.value.parking)) {
    errors.parking = 'Selecciona una opción de aparcamiento.'
  }

  fieldErrors.value = errors
  return errors
}

function onOriginInput() {
  originSelectionVersion.value += 1
  resolvingOriginAddress.value = false
  form.value.originCoordinates = null
  routeResult.value = null
  originSuggestions.value = []
  clearFieldError('origin')
  clearFieldError('route')
  originMessageType.value = 'statusInfo'
  originMessage.value = ''
  favoriteDraftOpen.value = false
}

function handleInstallPrompt(event) {
  event.preventDefault()
  installPromptEvent.value = event
  installAvailable.value = true
  installMessage.value = ''
}

function handleAppInstalled() {
  installPromptEvent.value = null
  installAvailable.value = false
  isStandalone.value = true
  installMessage.value = 'Blaccent se ha instalado.'
}

async function installPwa() {
  if (!installPromptEvent.value) return
  installPromptEvent.value.prompt()
  await installPromptEvent.value.userChoice
  installPromptEvent.value = null
  installAvailable.value = false
}

onMounted(async () => {
  isStandalone.value = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
    || window.navigator.standalone === true
  const userAgent = window.navigator.userAgent || ''
  showIosInstallHint.value = /iphone|ipad|ipod/i.test(userAgent)
    && !isStandalone.value
  window.addEventListener('beforeinstallprompt', handleInstallPrompt)
  window.addEventListener('appinstalled', handleAppInstalled)

  try {
    await checkSupabaseConnection()
    status.value = 'ok'
    try {
      estimateConfig.value = await getEstimateConfig()
      adminEstimateConfig.value = {
        fare_10_euros: estimateConfig.value.fare_10_cents / 100,
        fare_20_euros: estimateConfig.value.fare_20_cents / 100,
        fare_35_euros: estimateConfig.value.fare_35_cents / 100,
        fare_50_euros: estimateConfig.value.fare_50_cents / 100,
        fare_over_50_euros: estimateConfig.value.fare_over_50_cents / 100,
        parking_leg_euros: estimateConfig.value.parking_leg_cents / 100,
      }
    } catch {
      estimateConfig.value = {
        fare_10_cents: 100,
        fare_20_cents: 200,
        fare_35_cents: 300,
        fare_50_cents: 400,
        fare_over_50_cents: 500,
        parking_leg_cents: 200,
      }
    }
    await loadPublishedTrips()
    try {
      const adminProfile = await getAdminProfile()
      isAdmin.value = adminProfile.isAdmin
    } catch {
      isAdmin.value = false
    }
    if (accessEnabled) {
      // Restaurar este bloque al reactivar Magic Link; suscribirse antes de
      // recuperar sesión para recibir el retorno del enlace de correo.
      supabase.auth.onAuthStateChange((_event, nextSession) => {
        session.value = nextSession
        originFavorites.value = []
        originFavoritesLoaded.value = false
        originFavoritesMessage.value = ''
        favoriteDraftOpen.value = false
        renamingFavoriteId.value = null
        if (nextSession) loadPublishedTrips()
        else {
          publishedTrips.value = []
          selectedTrip.value = null
        }
      })

      onBeforeUnmount(() => {
        stopLiveLocationWatch()
      })
      session.value = await getCurrentSession()
      if (session.value) await loadPublishedTrips()
    }
  } catch {
    status.value = 'error'
  }
})

// Formulario y envío del Magic Link temporalmente desactivados.
// Al reactivarlos, restaurar signInWithOtp y esta función:
// async function requestAccess() {
//   authMessage.value = ''
//   try {
//     await signInWithOtp(email.value)
//     authMessage.value = 'Revisa tu correo y abre el enlace para iniciar sesion.'
//   } catch (error) {
//     authMessage.value = error.message
//   }
// }

async function logout() {
  await signOut()
  session.value = null
  originFavorites.value = []
  originFavoritesLoaded.value = false
  originFavoritesMessage.value = ''
  favoriteDraftOpen.value = false
  renamingFavoriteId.value = null
}

async function createTrip() {
  tripMessage.value = ''
  const errors = validateTrip()
  if (Object.keys(errors).length) {
    await showFirstFieldError(errors)
    return
  }

  publishing.value = true
  try {
    const trip = {
      ...form.value,
      seats: Number(form.value.seats),
      distanceKm: routeResult.value.outboundDistanceKm,
      outboundDistanceKm: routeResult.value.outboundDistanceKm,
      returnDistanceKm: routeResult.value.returnDistanceKm,
    }
    await publishTrip(trip)
    const legs = trip.mode === 'both'
      ? `Ida ${trip.departureTime} · Vuelta ${trip.returnTime}`
      : `${trip.mode === 'inbound' ? 'Vuelta' : 'Ida'} ${trip.departureTime}`
    tripMessage.value = `Viaje publicado: ${trip.origin.trim()} · ${trip.travelDate} · ${legs}. El formulario está listo para publicar otro viaje.`
    hasPublishedTrip.value = true
    Object.assign(form.value, {
      origin: '',
      travelDate: '',
      departureTime: '',
      returnTime: '',
      mode: '',
      seats: 3,
      parking: 'panoramis',
      originCoordinates: null,
    })
    originSelectionVersion.value += 1
    resolvingOriginAddress.value = false
    routeResult.value = null
    originSuggestions.value = []
    originMessage.value = ''
    fieldErrors.value = {}
    favoriteDraftOpen.value = false
    await loadPublishedTrips()
  } catch (error) {
    tripMessage.value = error.message
  } finally {
    publishing.value = false
  }
}

function updateOriginCoordinates(coordinates) {
  const selectionVersion = ++originSelectionVersion.value
  form.value.originCoordinates = coordinates
  form.value.origin = 'Buscando dirección cercana…'
  clearFieldError('origin')
  resolvingOriginAddress.value = true
  routeResult.value = null
  originSuggestions.value = []
  originMessageType.value = 'statusInfo'
  originMessage.value = 'Buscando la dirección de este punto…'
  favoriteDraftOpen.value = false
  reverseGeocodeMapOrigin(coordinates, selectionVersion)
}

async function reverseGeocodeMapOrigin(coordinates, selectionVersion) {
  try {
    const address = await reverseGeocodeOrigin(coordinates)
    if (selectionVersion !== originSelectionVersion.value) return
    form.value.origin = address
    originMessageType.value = 'statusSuccess'
    originMessage.value = 'Dirección actualizada. Ajusta el marcador si hace falta.'
  } catch {
    if (selectionVersion !== originSelectionVersion.value) return
    form.value.origin = `Punto del mapa (${coordinates.lat.toFixed(5)}, ${coordinates.lng.toFixed(5)})`
    originMessageType.value = 'statusWarning'
    originMessage.value = 'No encontramos una dirección para este punto; se guardará su ubicación en el mapa.'
  } finally {
    if (selectionVersion === originSelectionVersion.value) {
      resolvingOriginAddress.value = false
    }
  }
}

async function findOrigin() {
  originMessage.value = ''
  originSuggestions.value = []
  if (form.value.origin.trim().length < 3) {
    originMessageType.value = 'statusInfo'
    originMessage.value = 'Escribe al menos 3 caracteres para buscar. También puedes marcar el punto en el mapa.'
    return
  }

  searchingOrigins.value = true
  try {
    originSuggestions.value = await searchOriginResults(form.value.origin)
    if (originSuggestions.value.length) {
      originMessageType.value = 'statusInfo'
      originMessage.value = 'Elige el resultado más cercano a tu punto de salida.'
    } else {
      originMessageType.value = 'statusWarning'
      originMessage.value = 'No encontramos esa dirección. Prueba con un barrio o lugar cercano, o marca el punto en el mapa.'
    }
  } catch {
    originMessageType.value = 'statusError'
    originMessage.value = 'No se pudo completar la búsqueda ahora. Puedes marcar el punto en el mapa.'
  } finally {
    searchingOrigins.value = false
  }
}

function chooseOriginSuggestion(suggestion) {
  originSelectionVersion.value += 1
  resolvingOriginAddress.value = false
  form.value.origin = suggestion.label
  form.value.originCoordinates = { lat: suggestion.lat, lng: suggestion.lng }
  originSuggestions.value = []
  routeResult.value = null
  favoriteDraftOpen.value = false
  originMessageType.value = 'statusSuccess'
  originMessage.value = 'Ubicación seleccionada. Puedes ajustar el marcador arrastrándolo o haciendo clic en el mapa.'
}

function chooseOriginFavorite(favorite) {
  originSelectionVersion.value += 1
  resolvingOriginAddress.value = false
  form.value.origin = favorite.address
  form.value.originCoordinates = { lat: Number(favorite.lat), lng: Number(favorite.lng) }
  originSuggestions.value = []
  routeResult.value = null
  favoriteDraftOpen.value = false
  originMessageType.value = 'statusSuccess'
  originMessage.value = `«${favorite.label}» seleccionada. Puedes ajustar el marcador en el mapa.`
}

async function loadOriginFavorites() {
  if (loadingOriginFavorites.value) return
  loadingOriginFavorites.value = true
  originFavoritesMessage.value = ''
  try {
    originFavorites.value = await getOriginFavorites()
    originFavoritesLoaded.value = true
  } catch {
    originFavoritesMessage.value = 'No se pudieron cargar tus ubicaciones frecuentes. Puedes buscar una dirección o marcarla en el mapa.'
  } finally {
    loadingOriginFavorites.value = false
  }
}

async function openPublishTab() {
  activeTab.value = 'publish'
  if (!originFavoritesLoaded.value) await loadOriginFavorites()
}

function startSavingFavorite() {
  favoriteLabelDraft.value = form.value.origin.trim().slice(0, 60)
  favoriteDraftOpen.value = true
}

async function saveCurrentOriginFavorite() {
  savingFavorite.value = true
  originFavoritesMessage.value = ''
  try {
    const favorite = await saveOriginFavorite({
      label: favoriteLabelDraft.value,
      address: form.value.origin,
      ...form.value.originCoordinates,
    })
    originFavorites.value = [...originFavorites.value, favorite]
    favoriteDraftOpen.value = false
    originFavoritesMessage.value = 'Ubicación guardada en tus favoritos.'
  } catch {
    originFavoritesMessage.value = 'No se pudo guardar la ubicación. Inténtalo de nuevo.'
  } finally {
    savingFavorite.value = false
  }
}

function startRenamingFavorite(favorite) {
  renamingFavoriteId.value = favorite.id
  favoriteRenameDraft.value = favorite.label
}

async function saveFavoriteName(favorite) {
  try {
    const updated = await renameOriginFavorite(favorite.id, favoriteRenameDraft.value)
    originFavorites.value = originFavorites.value.map((item) =>
      item.id === favorite.id ? updated : item)
    renamingFavoriteId.value = null
    favoriteActionMessage.value = 'Nombre actualizado.'
  } catch {
    favoriteActionMessage.value = 'No se pudo cambiar el nombre. Inténtalo de nuevo.'
  }
}

async function removeOriginFavorite(favorite) {
  if (!window.confirm(`¿Eliminar «${favorite.label}» de tus ubicaciones frecuentes?`)) return
  try {
    await deleteOriginFavorite(favorite.id)
    originFavorites.value = originFavorites.value.filter((item) => item.id !== favorite.id)
    favoriteActionMessage.value = 'Ubicación eliminada.'
  } catch {
    favoriteActionMessage.value = 'No se pudo eliminar la ubicación. Inténtalo de nuevo.'
  }
}

async function calculateRoute() {
  tripMessage.value = ''
  if (!form.value.origin.trim()) {
    tripMessage.value = 'Indica el origen del viaje'
    return
  }

  calculatingRoute.value = true
  try {
    if (!form.value.originCoordinates) {
      originMessageType.value = 'statusWarning'
      originMessage.value = 'Busca la dirección y elige un resultado, o marca el punto de origen directamente en el mapa.'
      return
    }
    if (!form.value.mode) {
      originMessageType.value = 'statusWarning'
      originMessage.value = 'Selecciona si el viaje es solo de ida, solo de vuelta o de ida y vuelta antes de calcular.'
      return
    }
    routeResult.value = {
      ...await getRouteDistances({
        origin: form.value.originCoordinates,
        mode: form.value.mode,
      }),
      mode: form.value.mode,
    }
    clearFieldError('route')
  } catch {
    routeResult.value = null
    fieldErrors.value = {
      ...fieldErrors.value,
      route: 'No se pudo calcular la distancia. Comprueba el punto seleccionado e inténtalo de nuevo.',
    }
  } finally {
    calculatingRoute.value = false
  }
}

function routeDistanceLabel(distanceKm) {
  return new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 }).format(distanceKm)
}

async function loadPublishedTrips() {
  loadingPublishedTrips.value = true
  publishedTripsMessage.value = ''
  try {
    publishedTrips.value = await getPublishedTrips()
    publishedPage.value = Math.min(publishedPage.value, publishedPageCount.value)
  } catch (error) {
    publishedTripsMessage.value = `No se pudieron cargar los viajes publicados: ${error.message}`
  } finally {
    loadingPublishedTrips.value = false
  }
}

async function findTrips() {
  searchMessage.value = ''
  searchResults.value = []
  searching.value = true
  try {
    searchResults.value = await searchTrips(search.value)
    if (searchResults.value.length === 0) {
      searchMessage.value = 'No se encontraron viajes con esos datos.'
    }
  } catch (error) {
    searchMessage.value = error.message
  } finally {
    searching.value = false
  }
}

function legLabel(trip, leg) {
  const seats = leg === 'outbound' ? trip.outbound_seats : trip.return_seats
  return `${leg === 'outbound' ? 'Ida' : 'Vuelta'}: ${seats} ${seats === 1 ? 'plaza' : 'plazas'}`
}

function departureLabel(trip) {
  return trip.mode === 'inbound' ? 'Hora de vuelta' : 'Hora de ida'
}

function parkingLabel(parking) {
  return parking === 'panoramis' ? 'Parking Panoramis' : 'Parking gratuito'
}

function euros(cents) {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(cents / 100)
}

function estimate(trip, leg) {
  return estimateForLeg(trip, leg, estimateConfig.value)
}

function selectTrip(trip) {
  selectedTrip.value = trip
  selectedLeg.value = trip.mode === 'inbound' ? 'return' : 'outbound'
  acceptParking.value = trip.parking === 'panoramis'
  acceptEstimateTerms.value = false
  estimateAcceptanceSnapshot.value = null
  estimateMessage.value = ''
}

async function acceptCurrentEstimate() {
  if (!selectedTrip.value) return
  const currentEstimate = estimate(selectedTrip.value, selectedLeg.value)
  if (currentEstimate.fareCents === null) {
    estimateMessage.value = 'No puedes aceptar una estimación sin distancia calculada.'
    return
  }
  if (!acceptEstimateTerms.value) {
    estimateMessage.value = 'Acepta expresamente las estimaciones informativas antes de continuar.'
    return
  }
  if (selectedTrip.value.parking === 'panoramis' && !acceptParking.value) {
    estimateMessage.value = 'Acepta el parking o retira la solicitud.'
    return
  }

  const snapshot = {
    tripId: selectedTrip.value.id,
    leg: selectedLeg.value,
    parkingAccepted: selectedTrip.value.parking === 'panoramis' ? acceptParking.value : true,
    parkingOption: selectedTrip.value.parking,
    fareCents: currentEstimate.fareCents,
    vehicleParkingCents: currentEstimate.vehicleParkingCents,
    parkingCents: selectedTrip.value.parking === 'panoramis' && acceptParking.value
      ? currentEstimate.parkingCents
      : 0,
    participationCount: currentEstimate.participationCount,
    parkingPerParticipationCents: currentEstimate.parkingPerParticipationCents,
    totalCents: currentEstimate.fareCents
      + (selectedTrip.value.parking === 'panoramis' && acceptParking.value
        ? currentEstimate.parkingCents
        : 0),
  }

  try {
    await acceptEstimate({
      tripId: snapshot.tripId,
      leg: snapshot.leg,
      snapshot,
    })
    estimateAcceptanceSnapshot.value = snapshot
    estimateMessage.value = 'Estimaciones aceptadas y guardadas como instantánea informativa.'
  } catch (error) {
    estimateMessage.value = `No se pudieron guardar las estimaciones aceptadas: ${error.message}`
  }
}

async function withdrawEstimate() {
  if (!selectedTrip.value) return
  try {
    await withdrawEstimateAcceptance({
      tripId: selectedTrip.value.id,
      leg: selectedLeg.value,
    })
    acceptParking.value = false
    acceptEstimateTerms.value = false
    estimateAcceptanceSnapshot.value = null
    estimateMessage.value = 'Solicitud retirada. Las estimaciones no se aplicaron ni se convirtieron en deuda.'
  } catch (error) {
    estimateMessage.value = `No se pudo retirar la solicitud: ${error.message}`
  }
}

async function loadBookingRequests() {
  loadingBookingRequests.value = true
  bookingRequestsMessage.value = ''
  try {
    const [requests, reservations, notices, results] = await Promise.all([
      getBookingRequests(),
      getMyBookings(),
      getPassengerNotices(),
      getBookingResults(),
    ])
    bookingRequests.value = requests
    myBookings.value = reservations
    passengerNotices.value = notices
    bookingResults.value = results

    const tripIds = [...new Set([
      ...requests.map((booking) => booking.trip_id || booking.tripId).filter(Boolean),
      ...reservations.map((booking) => booking.trip_id || booking.tripId).filter(Boolean),
    ])]
    const liveSessions = await getLiveLegSessions({ tripIds })
    liveSessionsByLeg.value = Object.fromEntries(
      liveSessions
        .filter((session) => session.status === 'active')
        .map((session) => [`${session.trip_id}:${session.leg}`, session]),
    )
    subscribeToLiveLegSessions(tripIds)

    const targetIds = new Set([
      ...requests.map((booking) => booking.passenger_id || booking.passengerId).filter(Boolean),
      ...reservations.map((booking) => booking.trip?.driver_id || booking.trip?.driverId).filter(Boolean),
    ])
    const indicators = await Promise.all(
      [...targetIds].map(async (targetUserId) => [
        targetUserId,
        await getReliabilityIndicator({ targetUserId }),
      ]),
    )
    reliabilityByUserId.value = Object.fromEntries(indicators)
  } catch (error) {
    bookingRequestsMessage.value = error.message
  } finally {
    loadingBookingRequests.value = false
  }
}

async function openBookingRequests() {
  activeTab.value = 'requests'
  await loadBookingRequests()
}

async function requestSelectedSeat() {
  if (!selectedTrip.value || !estimateAcceptanceSnapshot.value) {
    bookingMessage.value = 'Acepta primero las estimaciones informativas.'
    return
  }
  try {
    await requestTripSeat({
      tripId: selectedTrip.value.id,
      leg: selectedLeg.value,
      snapshot: estimateAcceptanceSnapshot.value,
    })
    bookingMessage.value = 'Solicitud enviada. El conductor debe aceptar o rechazar cada tramo.'
  } catch (error) {
    bookingMessage.value = error.message
  }
}

async function decideBooking(booking, status) {
  respondingBookingId.value = booking.id
  try {
    await respondToBooking({ bookingId: booking.id, status })
    bookingRequests.value = bookingRequests.value.map((item) =>
      item.id === booking.id
        ? { ...item, status, decided_at: new Date().toISOString() }
        : item)
  } catch (error) {
    bookingRequestsMessage.value = error.message
  } finally {
    respondingBookingId.value = null
  }
}

async function cancelPassenger(booking) {
  const trip = booking.trip
  const time = booking.leg === 'return' ? trip?.return_time : trip?.departure_time
  const warning = 'La cancelación quedará registrada y podrá influir en tu fiabilidad.'
  if (!window.confirm(`${warning}\n¿Cancelar el tramo ${booking.leg === 'outbound' ? 'de ida' : 'de vuelta'}?`)) return
  try {
    await cancelPassengerBooking({ bookingId: booking.id })
    myBookings.value = myBookings.value.map((item) =>
      item.id === booking.id
        ? { ...item, status: 'cancelled_by_passenger', decided_at: new Date().toISOString() }
        : item)
  } catch (error) {
    bookingRequestsMessage.value = error.message
  }
}

async function cancelByDriver(booking) {
  if (!window.confirm('¿Cancelar este tramo para todos los pasajeros afectados?')) return
  try {
    await cancelBookingByDriver({ bookingId: booking.id })
    bookingRequests.value = bookingRequests.value.map((item) =>
      item.id === booking.id
        ? { ...item, status: 'cancelled_by_driver', decided_at: new Date().toISOString() }
        : item)
  } catch (error) {
    bookingRequestsMessage.value = error.message
  }
}

function liveSessionKey(tripId, leg) {
  return `${tripId}:${leg}`
}

function liveSessionForBooking(booking) {
  const tripId = booking.trip_id || booking.tripId
  return tripId ? liveSessionsByLeg.value[liveSessionKey(tripId, booking.leg)] : null
}

function liveLocationForBooking(booking) {
  if (booking.status !== 'confirmed') return null
  const session = liveSessionForBooking(booking)
  if (!session || !Number.isFinite(Number(session.current_lat)) || !Number.isFinite(Number(session.current_lng))) {
    return null
  }
  return session
}

function liveLocationUpdatedLabel(session) {
  if (!session?.updated_at) return 'Sin actualizar'
  const updated = new Date(session.updated_at)
  if (Number.isNaN(updated.getTime())) return 'Sin actualizar'
  return updated.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function subscribeToLiveLegSessions(tripIds) {
  if (liveLocationSubscription) liveLocationSubscription()
  if (liveLocationRefreshTimer) clearInterval(liveLocationRefreshTimer)

  liveLocationSubscription = subscribeLiveLegSessions({
    tripIds,
    onUpdate: (session) => {
      if (!session?.trip_id || !session?.leg) return
      const key = liveSessionKey(session.trip_id, session.leg)
      const updated = { ...liveSessionsByLeg.value }
      if (session.status === 'active') updated[key] = session
      else delete updated[key]
      liveSessionsByLeg.value = updated
    },
  })

  liveLocationRefreshTimer = setInterval(async () => {
    if (document.hidden) return
    try {
      const sessions = await getLiveLegSessions({ tripIds })
      liveSessionsByLeg.value = Object.fromEntries(
        sessions
          .filter((session) => session.status === 'active')
          .map((session) => [`${session.trip_id}:${session.leg}`, session]),
      )
    } catch {
      // La siguiente actualización intentará recuperar la ubicación.
    }
  }, 15000)
}

function stopLiveLocationWatch() {
  if (liveLocationWatchId !== null && navigator.geolocation) {
    navigator.geolocation.clearWatch(liveLocationWatchId)
  }
  liveLocationWatchId = null
}

async function startLiveLocation(booking) {
  liveLocationMessage.value = ''
  if (!navigator.geolocation) {
    liveLocationMessage.value = 'Este navegador no permite compartir la ubicación.'
    return
  }

  const tripId = booking.trip_id || booking.tripId
  try {
    const session = await startLiveLeg({ tripId, leg: booking.leg })
    liveSessionsByLeg.value = {
      ...liveSessionsByLeg.value,
      [liveSessionKey(tripId, booking.leg)]: session,
    }

    stopLiveLocationWatch()
    liveLocationWatchId = navigator.geolocation.watchPosition(
      async (position) => {
        try {
          await updateLiveLegLocation({
            sessionId: session.id,
            tripId,
            leg: booking.leg,
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy,
            heading: position.coords.heading,
            speed: position.coords.speed,
          })
        } catch (error) {
          liveLocationMessage.value = error.message
        }
      },
      (error) => {
        liveLocationMessage.value = error.code === error.PERMISSION_DENIED
          ? 'Has denegado el permiso de ubicación.'
          : 'No se pudo obtener la ubicación del dispositivo.'
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    )
    liveLocationMessage.value = 'Ubicación en vivo iniciada.'
  } catch (error) {
    liveLocationMessage.value = error.message
  }
}

async function stopLiveLocation(booking) {
  const session = liveSessionForBooking(booking)
  if (!session) return
  const tripId = booking.trip_id || booking.tripId
  try {
    stopLiveLocationWatch()
    await endLiveLeg({ sessionId: session.id, tripId, leg: booking.leg })
    const updated = { ...liveSessionsByLeg.value }
    delete updated[liveSessionKey(tripId, booking.leg)]
    liveSessionsByLeg.value = updated
    liveLocationMessage.value = 'Ubicación en vivo finalizada.'
  } catch (error) {
    liveLocationMessage.value = error.message
  }
}

async function classifyBooking(booking, result) {
  try {
    await closeBookingLeg({ bookingId: booking.id, result })
    await loadBookingRequests()
  } catch (error) {
    bookingRequestsMessage.value = error.message
  }
}

async function undoAbsence(booking) {
  try {
    await undoBookingAbsence({ bookingId: booking.id })
    await loadBookingRequests()
  } catch (error) {
    bookingRequestsMessage.value = error.message
  }
}

function bookingResult(booking) {
  return bookingResults.value.find((item) =>
    item.booking_id === booking.id || item.bookingId === booking.id)
}

function reliabilityForBooking(booking) {
  const targetUserId = booking.passenger_id || booking.passengerId
  const indicator = targetUserId ? reliabilityByUserId.value[targetUserId] : null
  return indicator?.enoughData ? indicator : null
}

function reliabilityForDriver(booking) {
  const targetUserId = booking.trip?.driver_id || booking.trip?.driverId
  const indicator = targetUserId ? reliabilityByUserId.value[targetUserId] : null
  return indicator?.enoughData ? indicator : null
}

function cancellationClassificationLabel(item) {
  const classification = item.classification
  if (classification === 'ordinary') return 'ordinaria'
  if (classification === 'late') return 'tardía'
  return 'cancelada por el conductor'
}

async function markNoticeRead(notice) {
  try {
    await markPassengerNoticeRead(notice.id)
    passengerNotices.value = passengerNotices.value.map((item) =>
      item.id === notice.id
        ? { ...item, read_at: new Date().toISOString(), readAt: new Date().toISOString() }
        : item)
  } catch (error) {
    bookingRequestsMessage.value = error.message
  }
}

async function openAdmin() {
  activeTab.value = 'admin'
  adminMessage.value = ''
  try {
    const [users, trips, bookings, stats, config] = await Promise.all([
      getAdminUsers(),
      getAdminTrips(),
      getAdminBookings(),
      getAdminStats(),
      getEstimateConfig(),
    ])
    adminUsers.value = users
    adminTrips.value = trips
    adminBookings.value = bookings
    adminStats.value = stats
    estimateConfig.value = config
    adminEstimateConfig.value = {
      fare_10_euros: config.fare_10_cents / 100,
      fare_20_euros: config.fare_20_cents / 100,
      fare_35_euros: config.fare_35_cents / 100,
      fare_50_euros: config.fare_50_cents / 100,
      fare_over_50_euros: config.fare_over_50_cents / 100,
      parking_leg_euros: config.parking_leg_cents / 100,
    }
  } catch (error) {
    adminMessage.value = error.message
  }
}

async function saveEstimateConfig() {
  adminMessage.value = ''
  try {
    const eurosToCents = (euros) => {
      const value = Number(euros)
      if (!Number.isFinite(value) || value < 0) throw new Error('Los importes deben ser 0 euros o superiores')
      return Math.round(value * 100)
    }
    const saved = await updateEstimateConfig({
      fare_10_cents: eurosToCents(adminEstimateConfig.value.fare_10_euros),
      fare_20_cents: eurosToCents(adminEstimateConfig.value.fare_20_euros),
      fare_35_cents: eurosToCents(adminEstimateConfig.value.fare_35_euros),
      fare_50_cents: eurosToCents(adminEstimateConfig.value.fare_50_euros),
      fare_over_50_cents: eurosToCents(adminEstimateConfig.value.fare_over_50_euros),
      parking_leg_cents: eurosToCents(adminEstimateConfig.value.parking_leg_euros),
    })
    estimateConfig.value = saved
    adminEstimateConfig.value = {
      fare_10_euros: saved.fare_10_cents / 100,
      fare_20_euros: saved.fare_20_cents / 100,
      fare_35_euros: saved.fare_35_cents / 100,
      fare_50_euros: saved.fare_50_cents / 100,
      fare_over_50_euros: saved.fare_over_50_cents / 100,
      parking_leg_euros: saved.parking_leg_cents / 100,
    }
    adminMessage.value = 'Configuración guardada. Las condiciones ya aceptadas no se modifican.'
  } catch (error) {
    adminMessage.value = error.message
  }
}

async function changeAdminRole(user, isAdminRole) {
  adminMessage.value = ''
  try {
    await setAdminUserRole({ userId: user.id, isAdmin: isAdminRole })
    await openAdmin()
  } catch (error) {
    adminMessage.value = error.message
  }
}

async function cancelTripAsAdmin(trip) {
  if (!window.confirm('¿Cancelar este viaje y sus reservas activas?')) return
  adminMessage.value = ''
  try {
    await cancelAdminTrip(trip.id)
    await openAdmin()
  } catch (error) {
    adminMessage.value = error.message
  }
}

async function cancelBookingAsAdmin(booking) {
  if (!window.confirm('¿Cancelar esta reserva?')) return
  adminMessage.value = ''
  try {
    await cancelAdminBooking(booking.id)
    await openAdmin()
  } catch (error) {
    adminMessage.value = error.message
  }
}

async function openHistory(includeAdmin = false) {
  activeTab.value = 'history'
  historyMessage.value = ''
  detailedHistory.value = null
  try {
    detailedHistory.value = await getDetailedHistory({ includeAdmin })
  } catch (error) {
    historyMessage.value = error.message
  }
}

function openPublishedTrips() {
  activeTab.value = 'published'
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

onBeforeUnmount(() => {
  window.removeEventListener('beforeinstallprompt', handleInstallPrompt)
  window.removeEventListener('appinstalled', handleAppInstalled)
  stopLiveLocationWatch()
  if (liveLocationSubscription) liveLocationSubscription()
  liveLocationSubscription = null
  if (liveLocationRefreshTimer) clearInterval(liveLocationRefreshTimer)
  liveLocationRefreshTimer = null
})
</script>

<template>
  <main :class="$style.page">
    <h1 :class="$style.title">Blaccent</h1>
    <p :class="$style.subtitle">Comparte coche hasta Panoramis</p>
    <aside v-if="!isStandalone" :class="$style.installBanner" aria-label="Instalar Blaccent">
      <span>Instala Blaccent para abrirla desde tu móvil.</span>
      <button v-if="installAvailable" type="button" @click="installPwa">Instalar app</button>
      <small v-else-if="showIosInstallHint">
        En Safari, pulsa Compartir y «Añadir a la pantalla de inicio».
      </small>
      <small v-else>
        Usa «Añadir a pantalla de inicio» o «Instalar aplicación» en el menú del navegador.
      </small>
      <p v-if="installMessage" role="status">{{ installMessage }}</p>
    </aside>
    <p :class="[$style.status, $style[status]]" role="status">
      <template v-if="status === 'checking'">Comprobando conexión…</template>
      <template v-else-if="status === 'ok'">Conectado con Supabase</template>
      <template v-else>No se pudo conectar con Supabase. Revisa la configuración del entorno.</template>
    </p>
    <p v-if="localDemoMode" :class="$style.demoNotice">
      Modo de desarrollo: los viajes se guardan solo en este navegador y no se envían a Supabase.
    </p>

    <!-- Formulario Magic Link desactivado temporalmente en todos los entornos.
    <template v-if="accessEnabled && status === 'ok' && !session">
      <form :class="$style.card" @submit.prevent="requestAccess">
        <label>
          Correo de Accenture
          <input v-model="email" type="email" autocomplete="email" placeholder="nombre@accenture.com" required />
        </label>
        <button type="submit">Enviar Magic Link</button>
        <p v-if="authMessage" role="status">{{ authMessage }}</p>
      </form>
    </template>
    -->

    <template v-if="status === 'ok'">
      <div v-if="session" :class="$style.user">
        <span>{{ session.user.email }}</span>
        <button type="button" @click="logout">Cerrar sesion</button>
      </div>

      <div :class="$style.tabs" role="tablist" aria-label="Funciones de viajes">
        <button
          id="search-tab"
          type="button"
          role="tab"
          aria-controls="search-panel"
          :aria-selected="activeTab === 'search'"
          :class="[$style.tab, activeTab === 'search' && $style.activeTab]"
          @click="activeTab = 'search'"
        >
          Buscar viajes
        </button>
        <button
          id="published-tab"
          type="button"
          role="tab"
          aria-controls="published-panel"
          :aria-selected="activeTab === 'published'"
          :class="[$style.tab, activeTab === 'published' && $style.activeTab]"
          @click="openPublishedTrips"
        >
          Viajes publicados
        </button>
        <button
          id="publish-tab"
          type="button"
          role="tab"
          aria-controls="publish-panel"
          :aria-selected="activeTab === 'publish'"
          :class="[$style.tab, activeTab === 'publish' && $style.activeTab]"
          @click="openPublishTab"
        >
          Publicar viaje
        </button>
        <button
          id="requests-tab"
          type="button"
          role="tab"
          aria-controls="requests-panel"
          :aria-selected="activeTab === 'requests'"
          :class="[$style.tab, activeTab === 'requests' && $style.activeTab]"
          @click="openBookingRequests"
        >
          Solicitudes
        </button>
        <button
          id="history-tab"
          type="button"
          role="tab"
          aria-controls="history-panel"
          :aria-selected="activeTab === 'history'"
          :class="[$style.tab, activeTab === 'history' && $style.activeTab]"
          @click="openHistory(false)"
        >
          Mi historial
        </button>
        <button
          v-if="isAdmin"
          id="admin-tab"
          type="button"
          role="tab"
          aria-controls="admin-panel"
          :aria-selected="activeTab === 'admin'"
          :class="[$style.tab, activeTab === 'admin' && $style.activeTab]"
          @click="openAdmin"
        >
          Administración
        </button>
      </div>

      <section
        v-if="activeTab === 'search'"
        id="search-panel"
        :class="[$style.searchPanel, searchResults.length > 0 && $style.hasSearchResults]"
        role="tabpanel"
        aria-labelledby="search-tab"
      >
        <form :class="[$style.card, $style.searchForm]" @submit.prevent="findTrips">
          <h2 :class="$style.sectionTitle">Buscar viajes</h2>
          <div :class="$style.row">
            <label>
              Origen
              <input v-model="search.origin" required placeholder="Ej. San Vicente" />
            </label>
            <label>
              Fecha
              <input v-model="search.travelDate" type="date" required />
            </label>
          </div>
          <button type="submit" :disabled="searching">
            {{ searching ? 'Buscando…' : 'Buscar' }}
          </button>
          <p v-if="searchMessage" role="status">{{ searchMessage }}</p>
        </form>

        <section v-if="searchResults.length" :class="$style.results" aria-label="Resultados de viajes">
          <article v-for="trip in searchResults" :key="trip.id" :class="$style.resultCard">
            <h3>{{ trip.origin }} → {{ trip.destination }}</h3>
            <p>{{ trip.travel_date }} · {{ departureLabel(trip) }}: {{ trip.departure_time }}</p>
            <p v-if="trip.mode === 'both' && trip.return_time">
              Hora de vuelta: {{ trip.return_time }}
            </p>
            <div :class="$style.availability">
              <strong v-if="trip.mode === 'outbound' || trip.mode === 'both'">
                {{ legLabel(trip, 'outbound') }}
              </strong>
              <strong v-if="trip.mode === 'inbound' || trip.mode === 'both'">
                {{ legLabel(trip, 'return') }}
              </strong>
            </div>
            <p :class="$style.destination">{{ parkingLabel(trip.parking) }}</p>
            <p v-if="estimate(trip, trip.mode === 'inbound' ? 'return' : 'outbound').fareCents !== null">
              Estimación informativa:
              {{ euros(estimate(trip, trip.mode === 'inbound' ? 'return' : 'outbound').fareCents) }}
              de desplazamiento
              <span v-if="trip.parking === 'panoramis'">
                + {{ euros(estimate(trip, trip.mode === 'inbound' ? 'return' : 'outbound').parkingCents) }} de parking
              </span>
            </p>
          </article>
        </section>

        <section :class="$style.publishedTrips" aria-labelledby="published-title">
          <h2 id="published-title" :class="$style.sectionTitle">Últimos viajes publicados</h2>
          <p v-if="loadingPublishedTrips" role="status">Cargando viajes publicados…</p>
          <p v-else-if="publishedTripsMessage" role="alert">{{ publishedTripsMessage }}</p>
          <p v-else-if="publishedTrips.length === 0" :class="$style.emptyState">
            Todavía no hay viajes publicados.
          </p>
          <div v-else :class="$style.results">
            <article
              v-for="trip in publishedTripPreview"
              :key="trip.id"
              :class="[$style.resultCard, selectedTrip?.id === trip.id && $style.selectedCard]"
            >
              <h3>{{ trip.origin }} → {{ trip.destination }}</h3>
              <p>{{ trip.travel_date }} · {{ departureLabel(trip) }}: {{ trip.departure_time }}</p>
              <p v-if="trip.mode === 'both' && trip.return_time">
                Hora de vuelta: {{ trip.return_time }}
              </p>
              <div :class="$style.availability">
                <strong v-if="trip.mode === 'outbound' || trip.mode === 'both'">
                  {{ legLabel(trip, 'outbound') }}
                </strong>
                <strong v-if="trip.mode === 'inbound' || trip.mode === 'both'">
                  {{ legLabel(trip, 'return') }}
                </strong>
              </div>
              <button
                type="button"
                :aria-pressed="selectedTrip?.id === trip.id"
                @click="selectTrip(trip)"
              >
                {{ selectedTrip?.id === trip.id ? 'Viaje seleccionado' : 'Seleccionar viaje' }}
              </button>
            </article>
          </div>
          <button
            v-if="publishedTrips.length > publishedTripPreview.length"
            type="button"
            :class="$style.viewAllButton"
            @click="openPublishedTrips"
          >
            Ver todos los viajes ({{ publishedTrips.length }})
          </button>
          <article v-if="selectedTrip" :class="[$style.resultCard, $style.tripDetails]" aria-live="polite">
            <h3>Viaje seleccionado</h3>
            <p>{{ selectedTrip.origin }} → {{ selectedTrip.destination }}</p>
            <p>{{ selectedTrip.travel_date }} · {{ departureLabel(selectedTrip) }}: {{ selectedTrip.departure_time }}</p>
            <p v-if="selectedTrip.mode === 'both' && selectedTrip.return_time">
              Hora de vuelta: {{ selectedTrip.return_time }}
            </p>
            <p>{{ parkingLabel(selectedTrip.parking) }}</p>
            <fieldset v-if="selectedTrip.mode === 'both'" :class="$style.legChoice">
              <legend>Tramo solicitado</legend>
              <label>
                <input v-model="selectedLeg" type="radio" value="outbound" />
                Ida
              </label>
              <label>
                <input v-model="selectedLeg" type="radio" value="return" />
                Vuelta
              </label>
              <label>
                <input v-model="selectedLeg" type="radio" value="both" />
                Ida y vuelta
              </label>
            </fieldset>
            <template v-if="estimate(selectedTrip, selectedLeg).fareCents !== null">
              <div :class="$style.estimateBox" aria-label="Estimación informativa">
                <h4>Estimaciones informativas</h4>
                <p>Desplazamiento: <strong>{{ euros(estimate(selectedTrip, selectedLeg).fareCents) }}</strong></p>
                <p v-if="selectedTrip.parking === 'panoramis'">
                  Parking del vehículo:
                  <strong>{{ euros(estimate(selectedTrip, selectedLeg).vehicleParkingCents) }}</strong>
                </p>
                <p v-if="selectedTrip.parking === 'panoramis'">
                  Participaciones aplicables:
                  <strong>{{ estimate(selectedTrip, selectedLeg).participationCount }}</strong>
                </p>
                <p v-if="selectedTrip.parking === 'panoramis'">
                  Aportación orientativa de parking:
                  <strong>{{ euros(estimate(selectedTrip, selectedLeg).parkingCents) }}</strong>
                </p>
                <p>
                  Total orientativo:
                  <strong>
                    {{ euros(
                      estimate(selectedTrip, selectedLeg).fareCents
                      + (acceptParking ? estimate(selectedTrip, selectedLeg).parkingCents : 0)
                    ) }}
                  </strong>
                </p>
              </div>
            </template>
            <template v-else>
              <p :class="$style.estimateBox">
                La distancia por carretera aún no está disponible. No se muestra un importe estimado.
              </p>
            </template>
            <template v-if="selectedTrip.parking === 'panoramis'">
              <label :class="$style.acceptParking">
                <input v-model="acceptParking" type="checkbox" />
                Acepto el parking de Panoramis como estimación informativa
              </label>
              <button
                v-if="!acceptParking"
                type="button"
                @click="withdrawEstimate"
              >
                Retirar solicitud
              </button>
            </template>
            <template v-if="estimate(selectedTrip, selectedLeg).fareCents !== null">
              <label :class="$style.acceptParking">
                <input
                  v-model="acceptEstimateTerms"
                  type="checkbox"
                  :disabled="selectedTrip.parking === 'panoramis' && !acceptParking"
                />
                Acepto expresamente estas estimaciones informativas
              </label>
              <button
                type="button"
                :disabled="!acceptEstimateTerms"
                @click="acceptCurrentEstimate"
              >
                Aceptar estimaciones
              </button>
            </template>
            <p v-if="estimateAcceptanceSnapshot" :class="$style.acceptanceBox">
              Condiciones guardadas: {{ euros(estimateAcceptanceSnapshot.totalCents) }} en total,
              {{ estimateAcceptanceSnapshot.participationCount }}
              {{ estimateAcceptanceSnapshot.participationCount === 1 ? 'participación' : 'participaciones' }}.
              No se recalcularán por cambios posteriores.
            </p>
            <button
              v-if="estimateAcceptanceSnapshot"
              type="button"
              @click="requestSelectedSeat"
            >
              Solicitar plaza
            </button>
            <p v-if="bookingMessage" role="status">{{ bookingMessage }}</p>
            <p :class="$style.disclaimer">
              Estos importes no son gastos reales verificados, una deuda ni una solicitud de pago.
              Los acuerdos económicos se realizan fuera de Blaccent.
            </p>
            <p v-if="estimateMessage" role="status">{{ estimateMessage }}</p>
          </article>
        </section>
      </section>

      <section
        v-else-if="activeTab === 'published'"
        id="published-panel"
        role="tabpanel"
        aria-labelledby="published-tab"
        :class="$style.publishedTrips"
      >
        <h2 :class="$style.sectionTitle">Todos los viajes publicados</h2>
        <p v-if="loadingPublishedTrips" role="status">Cargando viajes publicados…</p>
        <p v-else-if="publishedTripsMessage" role="alert">{{ publishedTripsMessage }}</p>
        <p v-else-if="publishedTrips.length === 0" :class="$style.emptyState">
          Todavía no hay viajes publicados.
        </p>
        <template v-else>
          <p :class="$style.pageSummary">
            Mostrando {{ (publishedPage - 1) * publishedPageSize + 1 }}–{{ Math.min(publishedPage * publishedPageSize, publishedTrips.length) }}
            de {{ publishedTrips.length }} viajes
          </p>
          <div :class="$style.results">
            <article
              v-for="trip in visiblePublishedTrips"
              :key="trip.id"
              :class="$style.resultCard"
            >
              <h3>{{ trip.origin }} → {{ trip.destination }}</h3>
              <p>{{ trip.travel_date }} · {{ departureLabel(trip) }}: {{ trip.departure_time }}</p>
              <p v-if="trip.mode === 'both' && trip.return_time">Hora de vuelta: {{ trip.return_time }}</p>
              <div :class="$style.availability">
                <strong v-if="trip.mode === 'outbound' || trip.mode === 'both'">
                  {{ legLabel(trip, 'outbound') }}
                </strong>
                <strong v-if="trip.mode === 'inbound' || trip.mode === 'both'">
                  {{ legLabel(trip, 'return') }}
                </strong>
              </div>
              <p :class="$style.destination">{{ parkingLabel(trip.parking) }}</p>
            </article>
          </div>
          <nav v-if="publishedPageCount > 1" :class="$style.pagination" aria-label="Paginación de viajes">
            <button
              type="button"
              :disabled="publishedPage === 1"
              @click="publishedPage -= 1"
            >
              Anterior
            </button>
            <span aria-live="polite">Página {{ publishedPage }} de {{ publishedPageCount }}</span>
            <button
              type="button"
              :disabled="publishedPage === publishedPageCount"
              @click="publishedPage += 1"
            >
              Siguiente
            </button>
          </nav>
        </template>
      </section>

      <section
        v-else-if="activeTab === 'requests'"
        id="requests-panel"
        role="tabpanel"
        aria-labelledby="requests-tab"
        :class="$style.card"
      >
        <h2 :class="$style.sectionTitle">Solicitudes de plazas</h2>
        <p v-if="loadingBookingRequests" role="status">Cargando solicitudes…</p>
        <p v-else-if="bookingRequestsMessage" role="alert">{{ bookingRequestsMessage }}</p>
        <p v-if="liveLocationMessage" role="status">{{ liveLocationMessage }}</p>
        <p v-else-if="bookingRequests.length === 0" :class="$style.emptyState">
          No hay solicitudes pendientes ni recibidas.
        </p>
        <section v-if="passengerNotices.length" aria-labelledby="passenger-notices-title">
          <h3 id="passenger-notices-title">Avisos de cancelación</h3>
          <div :class="$style.results">
            <article
              v-for="notice in passengerNotices"
              :key="`notice-${notice.id}`"
              :class="$style.resultCard"
            >
              <p>{{ notice.message }}</p>
              <p v-if="!(notice.read_at || notice.readAt)">
                <strong>Aviso pendiente de leer</strong>
              </p>
              <button
                v-if="!(notice.read_at || notice.readAt)"
                type="button"
                @click="markNoticeRead(notice)"
              >
                Marcar como leído
              </button>
            </article>
          </div>
        </section>
        <section v-if="myBookings.length" aria-labelledby="my-bookings-title">
          <h3 id="my-bookings-title">Mis reservas y solicitudes</h3>
          <div :class="$style.results">
            <article v-for="booking in myBookings" :key="`my-${booking.id}`" :class="$style.resultCard">
              <p>
                {{ booking.trip?.origin || 'Origen' }} → {{ booking.trip?.destination || 'Panoramis' }}
              </p>
              <p>{{ booking.trip?.travel_date || '' }} · {{ booking.leg === 'outbound' ? 'Ida' : 'Vuelta' }}</p>
              <p>Estado: <strong>{{ booking.status }}</strong></p>
              <p v-if="reliabilityForDriver(booking)">
                Fiabilidad del conductor:
                <strong>{{ reliabilityForDriver(booking).percentage }}%</strong>
              </p>
              <template v-if="booking.status === 'confirmed'">
                <template v-if="liveLocationForBooking(booking)">
                  <p role="status">
                    Ubicación en vivo:
                    <strong>
                      {{ Number(liveLocationForBooking(booking).current_lat).toFixed(5) }},
                      {{ Number(liveLocationForBooking(booking).current_lng).toFixed(5) }}
                    </strong>
                  </p>
                  <p v-if="liveLocationForBooking(booking).accuracy">
                    Precisión aproximada: {{ Number(liveLocationForBooking(booking).accuracy).toFixed(0) }} m
                  </p>
                  <p>Última actualización: {{ liveLocationUpdatedLabel(liveLocationForBooking(booking)) }}</p>
                </template>
                <p v-else role="status">El conductor aún no ha compartido una posición en este tramo.</p>
              </template>
              <button
                v-if="['pending', 'confirmed'].includes(booking.status)"
                type="button"
                @click="cancelPassenger(booking)"
              >
                Cancelar tramo
              </button>
            </article>
          </div>
        </section>
        <div v-else :class="$style.results">
          <article v-for="booking in bookingRequests" :key="booking.id" :class="$style.resultCard">
            <h3>
              {{ booking.trip?.origin || 'Viaje' }} → {{ booking.trip?.destination || 'Panoramis' }}
            </h3>
            <p>
              {{ booking.trip?.travel_date || '' }} ·
              {{ booking.leg === 'outbound' ? 'Ida' : 'Vuelta' }}
            </p>
            <p>Estado: <strong>{{ booking.status }}</strong></p>
            <p v-if="reliabilityForBooking(booking)">
              Fiabilidad del pasajero:
              <strong>{{ reliabilityForBooking(booking).percentage }}%</strong>
            </p>
            <template v-if="booking.status === 'pending'">
              <button
                type="button"
                :disabled="respondingBookingId === booking.id"
                @click="decideBooking(booking, 'confirmed')"
              >
                Confirmar plaza
              </button>
              <button
                type="button"
                :disabled="respondingBookingId === booking.id"
                @click="decideBooking(booking, 'rejected')"
              >
                Rechazar
              </button>
            </template>
            <template v-if="booking.status === 'confirmed'">
              <button
                v-if="!liveSessionForBooking(booking)"
                type="button"
                @click="startLiveLocation(booking)"
              >
                Iniciar ubicación en vivo
              </button>
              <button
                v-else
                type="button"
                @click="stopLiveLocation(booking)"
              >
                Finalizar ubicación en vivo
              </button>
              <p v-if="bookingResult(booking)">
                Resultado: <strong>{{ bookingResult(booking).result || bookingResult(booking).result }}</strong>
              </p>
              <template v-if="!bookingResult(booking)">
                <button type="button" @click="classifyBooking(booking, 'completed')">
                  Marcar completado
                </button>
                <button type="button" @click="classifyBooking(booking, 'absence')">
                  Marcar ausencia
                </button>
              </template>
              <button
                v-if="bookingResult(booking)?.result === 'absence'"
                type="button"
                @click="undoAbsence(booking)"
              >
                Deshacer ausencia
              </button>
            </template>
            <button
              v-if="['pending', 'confirmed'].includes(booking.status)"
              type="button"
              @click="cancelByDriver(booking)"
            >
              Cancelar tramo como conductor
            </button>
          </article>
        </div>
      </section>

      <section
        v-else-if="activeTab === 'admin'"
        id="admin-panel"
        role="tabpanel"
        aria-labelledby="admin-tab"
        :class="$style.card"
      >
        <h2 :class="$style.sectionTitle">Administración</h2>
        <p :class="$style.disclaimer">Acceso limitado a administración autorizada.</p>
        <p v-if="adminMessage" role="alert">{{ adminMessage }}</p>

        <h3>Estadísticas de uso</h3>
        <p>
          Usuarios: {{ adminStats.users ?? 0 }} · Administradores: {{ adminStats.admins ?? 0 }} ·
          Viajes: {{ adminStats.trips ?? 0 }} · Reservas: {{ adminStats.bookings ?? 0 }}
        </p>
        <p>
          Viajes activos: {{ adminStats.activeTrips ?? 0 }} · Cancelados: {{ adminStats.cancelledTrips ?? 0 }} ·
          Confirmadas: {{ adminStats.confirmedBookings ?? 0 }} · Pendientes: {{ adminStats.pendingBookings ?? 0 }}
        </p>

        <h3>Configuración de estimaciones</h3>
        <p :class="$style.disclaimer">
          Los cambios se aplican a nuevas estimaciones. Las condiciones aceptadas permanecen bloqueadas.
        </p>
        <form @submit.prevent="saveEstimateConfig">
          <label>Hasta 10 km (€)
            <input v-model.number="adminEstimateConfig.fare_10_euros" type="number" min="0" step="0.01" required />
          </label>
          <label>Más de 10 hasta 20 km (€)
            <input v-model.number="adminEstimateConfig.fare_20_euros" type="number" min="0" step="0.01" required />
          </label>
          <label>Más de 20 hasta 35 km (€)
            <input v-model.number="adminEstimateConfig.fare_35_euros" type="number" min="0" step="0.01" required />
          </label>
          <label>Más de 35 hasta 50 km (€)
            <input v-model.number="adminEstimateConfig.fare_50_euros" type="number" min="0" step="0.01" required />
          </label>
          <label>Más de 50 km (€)
            <input v-model.number="adminEstimateConfig.fare_over_50_euros" type="number" min="0" step="0.01" required />
          </label>
          <label>Parking Panoramis por tramo (€)
            <input v-model.number="adminEstimateConfig.parking_leg_euros" type="number" min="0" step="0.01" required />
          </label>
          <button type="submit">Guardar tarifas y parking</button>
        </form>

        <h3>Usuarios</h3>
        <p v-if="adminUsers.length === 0" :class="$style.emptyState">No hay usuarios para mostrar.</p>
        <div v-else :class="$style.results">
          <article v-for="user in adminUsers" :key="user.id" :class="$style.resultCard">
            <p><strong>{{ user.display_name || user.email || 'Usuario sin correo' }}</strong></p>
            <p>{{ user.email }}</p>
            <button
              v-if="!user.is_admin"
              type="button"
              @click="changeAdminRole(user, true)"
            >Autorizar administración</button>
            <button
              v-else
              type="button"
              @click="changeAdminRole(user, false)"
            >Retirar administración</button>
          </article>
        </div>

        <h3>Viajes</h3>
        <p v-if="adminTrips.length === 0" :class="$style.emptyState">No hay viajes para mostrar.</p>
        <div v-else :class="$style.results">
          <article v-for="trip in adminTrips" :key="trip.id" :class="$style.resultCard">
            <p><strong>{{ trip.origin }} → {{ trip.destination }}</strong></p>
            <p>{{ trip.travel_date }} · {{ trip.departure_time }} · {{ trip.status === 'cancelled' ? 'Cancelado' : 'Activo' }}</p>
            <button
              v-if="trip.status !== 'cancelled'"
              type="button"
              @click="cancelTripAsAdmin(trip)"
            >Cancelar viaje</button>
          </article>
        </div>

        <h3>Reservas</h3>
        <p v-if="adminBookings.length === 0" :class="$style.emptyState">No hay reservas para mostrar.</p>
        <div v-else :class="$style.results">
          <article v-for="booking in adminBookings" :key="booking.id" :class="$style.resultCard">
            <p><strong>{{ booking.trip_origin }} · {{ booking.travel_date }}</strong></p>
            <p>{{ booking.passenger_email }} · {{ booking.leg === 'outbound' ? 'Ida' : 'Vuelta' }} · {{ booking.status }}</p>
            <button
              v-if="booking.status === 'pending' || booking.status === 'confirmed'"
              type="button"
              @click="cancelBookingAsAdmin(booking)"
            >Cancelar reserva</button>
          </article>
        </div>
      </section>

      <section
        v-else-if="activeTab === 'history'"
        id="history-panel"
        role="tabpanel"
        aria-labelledby="history-tab"
        :class="$style.card"
      >
        <h2 :class="$style.sectionTitle">Historial detallado</h2>
        <p :class="$style.disclaimer">
          Visible solo para ti. Administración autorizada puede consultar el historial completo.
        </p>
        <button type="button" @click="openHistory(false)">Mi historial</button>
        <button type="button" @click="openHistory(true)">Historial de administración</button>
        <p v-if="historyMessage" role="alert">{{ historyMessage }}</p>
        <template v-if="detailedHistory">
          <p><strong>Vista:</strong> {{ detailedHistory.mode === 'admin' ? 'Administración autorizada' : 'Titular' }}</p>
          <h3>Cancelaciones</h3>
          <p v-if="detailedHistory.cancellations.length === 0" :class="$style.emptyState">
            No hay cancelaciones dentro del periodo de seis meses.
          </p>
          <ul v-else>
            <li v-for="item in detailedHistory.cancellations" :key="item.id">
              {{ item.leg === 'outbound' ? 'Ida' : 'Vuelta' }} ·
              {{ item.cancelled_by || item.cancelledBy }} ·
              {{ cancellationClassificationLabel(item) }} ·
              {{ item.occurred_at || item.occurredAt }}
            </li>
          </ul>
          <h3>Cierres y ausencias</h3>
          <p v-if="detailedHistory.results.length === 0" :class="$style.emptyState">
            No hay resultados de tramos dentro del periodo de seis meses.
          </p>
          <ul v-else>
            <li v-for="item in detailedHistory.results" :key="item.id">
              {{ item.leg === 'outbound' ? 'Ida' : 'Vuelta' }} ·
              {{ item.result === 'completed' ? 'Viaje completado' : 'Ausencia' }}
            </li>
          </ul>
          <h3>Correcciones de ausencias</h3>
          <p v-if="detailedHistory.corrections.length === 0" :class="$style.emptyState">
            No hay correcciones dentro del periodo de seis meses.
          </p>
          <ul v-else>
            <li v-for="item in detailedHistory.corrections" :key="item.id">
              Ausencia deshecha · corregida a viaje completado ·
              {{ item.corrected_at || item.correctedAt }}
            </li>
          </ul>
        </template>
      </section>

      <section
        v-else
        id="publish-panel"
        role="tabpanel"
        aria-labelledby="publish-tab"
      >
        <form :class="[$style.card, $style.publishForm]" novalidate @submit.prevent="createTrip">
          <h2 :class="$style.sectionTitle">Publicar viaje</h2>
          <p :class="$style.requiredNote">Los campos marcados con <span aria-hidden="true">*</span> son obligatorios.</p>
          <label>
            Modalidad del viaje <span :class="$style.requiredMark" aria-hidden="true">*</span>
            <select
              id="trip-mode"
              v-model="form.mode"
              required
              :aria-invalid="Boolean(fieldErrors.mode)"
              :aria-describedby="fieldErrors.mode ? 'trip-mode-help trip-mode-error' : 'trip-mode-help'"
              @change="clearFieldError('mode')"
            >
              <option disabled value="">Selecciona una opción</option>
              <option value="outbound">Solo ida</option>
              <option value="inbound">Solo vuelta</option>
              <option value="both">Ida y vuelta</option>
            </select>
            <span id="trip-mode-help" :class="$style.mapHelp">
              Elige los tramos que ofrecerás; la distancia se calculará para esa modalidad.
            </span>
            <span v-if="fieldErrors.mode" id="trip-mode-error" :class="$style.fieldError" role="alert">
              {{ fieldErrors.mode }}
            </span>
          </label>
          <section :class="$style.originCard" aria-labelledby="origin-title">
            <h3 id="origin-title" :class="$style.originTitle">¿Dónde empieza el viaje?</h3>
            <div :class="$style.favorites" aria-label="Ubicaciones frecuentes">
              <h4>Ubicaciones frecuentes</h4>
              <p v-if="loadingOriginFavorites">Cargando…</p>
              <p v-else-if="originFavoritesLoaded && !originFavorites.length">Aún no tienes ubicaciones guardadas.</p>
              <ul v-if="originFavorites.length">
                <li v-for="favorite in originFavorites" :key="favorite.id">
                  <template v-if="renamingFavoriteId === favorite.id">
                    <label>
                      Nombre
                      <input v-model="favoriteRenameDraft" maxlength="60" />
                    </label>
                    <button type="button" :class="$style.secondaryButton" @click="saveFavoriteName(favorite)">Guardar</button>
                    <button type="button" :class="$style.textButton" @click="renamingFavoriteId = null">Cancelar</button>
                  </template>
                  <template v-else>
                    <button
                      type="button"
                      :class="[$style.favoriteChoice, matchingOriginFavorite?.id === favorite.id && $style.selectedFavorite]"
                      :aria-pressed="matchingOriginFavorite?.id === favorite.id"
                      @click="chooseOriginFavorite(favorite)"
                    >
                      <strong>{{ favorite.label }}</strong>
                      <span :title="favorite.address">{{ favorite.address }}</span>
                    </button>
                    <details :class="$style.favoriteMenu">
                      <summary :aria-label="`Más opciones para ${favorite.label}`">Más</summary>
                      <button type="button" @click="startRenamingFavorite(favorite)">Renombrar</button>
                      <button type="button" @click="removeOriginFavorite(favorite)">Eliminar</button>
                    </details>
                  </template>
                </li>
              </ul>
              <p v-if="favoriteActionMessage" :class="$style.favoriteActionMessage" role="status">
                {{ favoriteActionMessage }}
              </p>
            </div>
            <label>
              Dirección o lugar <span :class="$style.requiredMark" aria-hidden="true">*</span>
              <input
                id="origin-address"
                v-model="form.origin"
                required
                maxlength="300"
                :aria-busy="resolvingOriginAddress"
                :aria-invalid="Boolean(fieldErrors.origin)"
                placeholder="Ej. San Vicente, Alicante"
                :aria-describedby="fieldErrors.origin ? 'origin-help origin-error' : 'origin-help'"
                @input="onOriginInput"
                @keydown.enter.prevent="findOrigin"
              />
            </label>
            <div :class="$style.originActions">
              <button type="button" :class="$style.secondaryButton" :disabled="searchingOrigins" @click="findOrigin">
                {{ searchingOrigins ? 'Buscando…' : 'Buscar en el mapa' }}
              </button>
              <span id="origin-help" :class="$style.mapHelp">También puedes elegir una ubicación frecuente o marcarla en el mapa.</span>
            </div>
            <p v-if="fieldErrors.origin" id="origin-error" :class="$style.fieldError" role="alert">
              {{ fieldErrors.origin }}
            </p>
            <p v-if="originMessage" :class="[$style.originMessage, $style[originMessageType]]" role="status" aria-live="polite">
              {{ originMessage }}
            </p>
            <ul v-if="originSuggestions.length" :class="$style.originSuggestions" aria-label="Resultados de búsqueda">
              <li v-for="suggestion in originSuggestions" :key="`${suggestion.lat}-${suggestion.lng}`">
                <button
                  type="button"
                  :title="suggestion.label"
                  :aria-label="suggestion.label"
                  @click="chooseOriginSuggestion(suggestion)"
                >
                  {{ suggestion.label }}
                </button>
              </li>
            </ul>

            <TripMap
              :origin="form.originCoordinates"
              :route-geometry="routeResult?.geometry"
              @update:origin="updateOriginCoordinates"
            />
            <p :class="$style.mapHelp">
              {{ form.originCoordinates
                ? 'Ajusta el punto arrastrando el marcador o tocando el mapa.'
                : 'Elige un resultado o toca el mapa para marcar el origen.' }}
            </p>
            <button
              id="calculate-route"
              :class="$style.primaryButton"
              type="button"
              :disabled="calculatingRoute || resolvingOriginAddress || !form.originCoordinates || !form.mode"
              :aria-describedby="fieldErrors.route ? 'route-error' : undefined"
              @click="calculateRoute"
            >
              {{ calculatingRoute ? 'Calculando ruta…' : 'Calcular distancia por carretera' }}
            </button>
            <p v-if="fieldErrors.route" id="route-error" :class="$style.fieldError" role="alert">
              {{ fieldErrors.route }}
            </p>
            <p v-if="routeResult" :class="$style.routeInfo" role="status">
              <template v-if="form.mode !== 'inbound'">
                Ida estimada: {{ routeDistanceLabel(routeResult.outboundDistanceKm) }} km
              </template>
              <template v-if="form.mode === 'both'"> · </template>
              <template v-if="form.mode !== 'outbound'">
                Vuelta estimada: {{ routeDistanceLabel(routeResult.returnDistanceKm) }} km
              </template>
            </p>
            <p v-if="matchingOriginFavorite && !favoriteDraftOpen" :class="$style.mapHelp">
              Este origen ya está guardado como «{{ matchingOriginFavorite.label }}».
            </p>
            <button
              v-else-if="form.originCoordinates && !favoriteDraftOpen"
              :class="$style.textButton"
              type="button"
              @click="startSavingFavorite"
            >
              Guardar origen en favoritos
            </button>
            <div v-if="favoriteDraftOpen" :class="$style.favoriteDraft">
              <label>
                Nombre del favorito
                <input v-model="favoriteLabelDraft" maxlength="60" required placeholder="Ej. Casa" />
              </label>
              <button type="button" :disabled="savingFavorite" @click="saveCurrentOriginFavorite">
                {{ savingFavorite ? 'Guardando…' : 'Guardar ubicación' }}
              </button>
              <button type="button" :class="$style.textButton" @click="favoriteDraftOpen = false">Cancelar</button>
            </div>
            <p v-if="originFavoritesMessage" :class="$style.originMessage" role="status" aria-live="polite">
              {{ originFavoritesMessage }}
            </p>
            <p :class="$style.mapHelp">
              Tu dirección se comparte con los servicios de mapas para buscar y calcular la ruta.
            </p>
          </section>
          <div :class="$style.row">
            <label>
              Fecha <span :class="$style.requiredMark" aria-hidden="true">*</span>
              <input
                id="trip-date"
                v-model="form.travelDate"
                type="date"
                required
                :aria-invalid="Boolean(fieldErrors.travelDate)"
                :aria-describedby="fieldErrors.travelDate ? 'trip-date-error' : undefined"
                @input="clearFieldError('travelDate')"
              />
              <span v-if="fieldErrors.travelDate" id="trip-date-error" :class="$style.fieldError" role="alert">
                {{ fieldErrors.travelDate }}
              </span>
            </label>
            <label>
              Plazas disponibles <span :class="$style.requiredMark" aria-hidden="true">*</span>
              <input
                id="trip-seats"
                v-model="form.seats"
                type="number"
                min="1"
                max="8"
                step="1"
                required
                :aria-invalid="Boolean(fieldErrors.seats)"
                :aria-describedby="fieldErrors.seats ? 'trip-seats-error' : undefined"
                @input="clearFieldError('seats')"
              />
              <span v-if="fieldErrors.seats" id="trip-seats-error" :class="$style.fieldError" role="alert">
                {{ fieldErrors.seats }}
              </span>
            </label>
          </div>
          <label v-if="form.mode === 'outbound'">
            Hora de ida <span :class="$style.requiredMark" aria-hidden="true">*</span>
            <input id="departure-time" v-model="form.departureTime" type="time" required :aria-invalid="Boolean(fieldErrors.departureTime)" :aria-describedby="fieldErrors.departureTime ? 'departure-time-error' : undefined" @input="clearFieldError('departureTime')" />
            <span v-if="fieldErrors.departureTime" id="departure-time-error" :class="$style.fieldError" role="alert">{{ fieldErrors.departureTime }}</span>
          </label>
          <label v-if="form.mode === 'inbound'">
            Hora de vuelta <span :class="$style.requiredMark" aria-hidden="true">*</span>
            <input id="departure-time" v-model="form.departureTime" type="time" required :aria-invalid="Boolean(fieldErrors.departureTime)" :aria-describedby="fieldErrors.departureTime ? 'departure-time-error' : undefined" @input="clearFieldError('departureTime')" />
            <span v-if="fieldErrors.departureTime" id="departure-time-error" :class="$style.fieldError" role="alert">{{ fieldErrors.departureTime }}</span>
          </label>
          <label v-if="form.mode === 'both'">
            Hora de ida <span :class="$style.requiredMark" aria-hidden="true">*</span>
            <input id="departure-time" v-model="form.departureTime" type="time" required :aria-invalid="Boolean(fieldErrors.departureTime)" :aria-describedby="fieldErrors.departureTime ? 'departure-time-error' : undefined" @input="clearFieldError('departureTime')" />
            <span v-if="fieldErrors.departureTime" id="departure-time-error" :class="$style.fieldError" role="alert">{{ fieldErrors.departureTime }}</span>
          </label>
          <label v-if="form.mode === 'both'">
            Hora de vuelta <span :class="$style.requiredMark" aria-hidden="true">*</span>
            <input id="return-time" v-model="form.returnTime" type="time" required :aria-invalid="Boolean(fieldErrors.returnTime)" :aria-describedby="fieldErrors.returnTime ? 'return-time-error' : undefined" @input="clearFieldError('returnTime')" />
            <span v-if="fieldErrors.returnTime" id="return-time-error" :class="$style.fieldError" role="alert">{{ fieldErrors.returnTime }}</span>
          </label>
          <label>
            Aparcamiento <span :class="$style.requiredMark" aria-hidden="true">*</span>
            <select id="trip-parking" v-model="form.parking" required :aria-invalid="Boolean(fieldErrors.parking)" :aria-describedby="fieldErrors.parking ? 'trip-parking-error' : undefined" @change="clearFieldError('parking')">
              <option value="panoramis">Parking Panoramis</option>
              <option value="free">Gratuito</option>
            </select>
            <span v-if="fieldErrors.parking" id="trip-parking-error" :class="$style.fieldError" role="alert">
              {{ fieldErrors.parking }}
            </span>
          </label>
          <p :class="$style.destination">Destino: Panoramis, Alicante</p>
          <button type="submit" :disabled="publishing">
            {{ publishing ? 'Publicando…' : hasPublishedTrip ? 'Publicar otro viaje' : 'Publicar viaje' }}
          </button>
          <p v-if="tripMessage" :class="tripMessage.startsWith('Viaje publicado:') ? $style.successMessage : $style.fieldError" :role="tripMessage.startsWith('Viaje publicado:') ? 'status' : 'alert'">
            {{ tripMessage }}
          </p>
        </form>
      </section>
    </template>
  </main>
</template>

<style module>
.page {
  min-height: 100vh;
  width: 100%;
  max-width: var(--max-width);
  margin: 0 auto;
  padding: clamp(1rem, 2.5vw, 2.5rem) clamp(0.75rem, 3vw, 2rem);
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  text-align: center;
}

.title {
  margin: 0;
  font-size: clamp(2rem, 5vw, 3.5rem);
  line-height: 1.1;
  color: var(--color-primary);
}

.subtitle {
  margin: var(--space-sm) 0 var(--space-lg);
  color: var(--color-muted);
}

.installBanner {
  margin: 0 0 var(--space-lg);
  padding: var(--space-sm);
  border: 1px solid #cbdcf0;
  border-radius: 0.75rem;
  background: #eef5fc;
  display: grid;
  gap: 0.5rem;
  align-items: center;
}

.installBanner button {
  justify-self: center;
  min-width: min(220px, 100%);
}

.installBanner small,
.installBanner p {
  margin: 0;
  color: var(--color-muted);
}

.demoNotice {
  margin: var(--space-sm) 0 0;
  padding: var(--space-sm);
  border-radius: 0.5rem;
  background: #fff4d6;
  color: #694d00;
  font-size: 0.9rem;
}

.originCard {
  grid-column: 1 / -1;
  display: grid;
  gap: 0.55rem;
  text-align: left;
  min-width: 0;
  padding: clamp(0.75rem, 1.2vw, 1rem);
  border: 1px solid #dfe5e3;
  border-radius: 0.75rem;
  background: #f8fbfa;
}

.originTitle {
  margin: 0;
  color: var(--color-primary);
  font-size: 1.05rem;
}

.originActions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-sm);
}

.originMessage {
  margin: 0;
  padding: 0.5rem 0.7rem;
  border-radius: 0.45rem;
  border-left: 3px solid #6b7280;
  background: #f1f3f5;
  color: #333;
  font-size: 0.9rem;
}

.statusSuccess {
  border-color: #16803c;
  background: #edf8f0;
}

.statusWarning {
  border-color: #a15c00;
  background: #fff6e5;
}

.statusError {
  border-color: var(--color-error);
  background: #fff0ef;
}

.statusInfo {
  border-color: var(--color-primary);
  background: #f6edff;
}

.originSuggestions,
.favorites ul {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.originSuggestions {
  max-height: 8rem;
  overflow-y: auto;
}

.originSuggestions button {
  width: 100%;
  overflow: hidden;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.favorites {
  display: grid;
  gap: 0.35rem;
}

.favorites h4 {
  margin: 0;
  color: var(--color-primary);
}

.favorites li {
  display: flex;
  align-items: stretch;
  gap: 0.25rem;
  min-width: 0;
  padding: 0.35rem;
  border: 1px solid #e5e5e5;
  border-radius: 0.65rem;
  background: white;
}

.favoriteChoice {
  display: grid;
  flex: 1 1 7rem;
  align-content: center;
  gap: 0.2rem;
  min-width: 0;
  min-height: 3rem;
  padding: 0.4rem 0.55rem;
  border: 0;
  background: transparent;
  color: var(--color-text);
  text-align: left;
}

.selectedFavorite {
  background: #f6edff;
  color: var(--color-primary);
}

.favoriteChoice span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-muted);
  font-size: 0.78rem;
}

.favoriteMenu {
  position: relative;
  align-self: center;
  flex: 0 0 auto;
}

.favoriteMenu summary {
  padding: 0.45rem;
  color: var(--color-muted);
  cursor: pointer;
  font-size: 0.8rem;
  list-style: none;
}

.favoriteMenu summary::-webkit-details-marker {
  display: none;
}

.favoriteMenu summary::after {
  content: " ⋯";
}

.favoriteMenu[open] {
  z-index: 2;
}

.favoriteMenu[open] > button {
  display: block;
  width: 100%;
  min-height: 2.25rem;
  padding: 0.45rem 0.65rem;
  border-radius: 0;
  background: white;
  color: var(--color-text);
  text-align: left;
  white-space: nowrap;
}

.favoriteMenu[open] > button:hover,
.favoriteMenu[open] > button:focus-visible {
  background: #f1f3f5;
}

.favoriteActionMessage {
  font-size: 0.85rem;
}

.primaryButton {
  justify-self: start;
  min-width: min(100%, 15rem);
  font-weight: 700;
}

.secondaryButton {
  background: #f1f3f5;
  color: var(--color-text);
}

.textButton {
  min-height: 2.25rem;
  padding: 0.35rem 0.5rem;
  background: transparent;
  color: var(--color-primary);
}

.favoriteDraft {
  display: flex;
  align-items: end;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.mapHelp {
  margin: 0;
  color: var(--color-muted);
  font-size: 0.82rem;
}

.requiredNote {
  margin: 0;
  color: var(--color-muted);
  font-size: 0.9rem;
}

.requiredMark {
  color: var(--color-danger, #b42318);
  font-weight: 700;
}

.fieldError {
  display: block;
  margin: 0.35rem 0 0;
  color: var(--color-danger, #b42318);
  font-size: 0.875rem;
}

.successMessage {
  margin: 0;
  color: var(--color-success, #067647);
}

.routeInfo {
  margin: 0;
  font-weight: 600;
}

.status {
  margin: 0;
  font-size: 0.95rem;
}

.tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.25rem;
  width: 100%;
  margin-top: var(--space-lg);
  padding: 0.25rem;
  border-radius: 0.75rem;
  background: #f0f0f0;
}

.tab {
  border: 0;
  border-radius: 0.55rem;
  min-width: 0;
  padding: 0.65rem clamp(0.25rem, 1vw, 0.75rem);
  background: transparent;
  color: var(--color-muted);
  font-weight: 600;
  line-height: 1.25;
}

.activeTab {
  background: white;
  color: var(--color-primary);
  box-shadow: 0 1px 3px #0000001a;
}

.card {
  width: 100%;
  min-width: 0;
  display: grid;
  gap: var(--space-md);
  margin-top: var(--space-md);
  text-align: left;
  border: 1px solid #e5e5e5;
  border-radius: 0.75rem;
  padding: clamp(1rem, 2vw, 1.75rem);
  background: white;
}

.publishForm > .sectionTitle,
.publishForm > .requiredNote,
.publishForm > .destination,
.publishForm > button,
.publishForm > [role="status"],
.publishForm > [role="alert"] {
  grid-column: 1 / -1;
}

.publishForm > label:first-of-type {
  grid-column: 1 / -1;
}

.row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-md);
}

.destination,
.card p {
  margin: 0;
  color: var(--color-muted);
  font-size: 0.9rem;
}

.sectionTitle {
  margin: 0;
  color: var(--color-primary);
  font-size: clamp(1.1rem, 1.2vw + 0.85rem, 1.45rem);
}

.results {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
  align-items: start;
  gap: var(--space-md);
  margin-top: var(--space-md);
}

.searchPanel {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-md);
}

.searchForm {
  grid-column: 1 / -1;
}

.publishedTrips {
  min-width: 0;
  margin-top: var(--space-lg);
  text-align: left;
}

.publishedTrips > .sectionTitle {
  margin-bottom: var(--space-md);
}

.viewAllButton {
  margin-top: var(--space-md);
}

.pageSummary {
  margin: 0;
  color: var(--color-muted);
}

.pagination {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: var(--space-md);
  margin-top: var(--space-lg);
}

.pagination span {
  color: var(--color-muted);
  white-space: nowrap;
}

.emptyState {
  color: var(--color-muted);
  font-size: 0.9rem;
}

.resultCard {
  min-width: 0;
  overflow-wrap: anywhere;
  border: 1px solid #dfe5e3;
  border-radius: 0.75rem;
  padding: clamp(0.85rem, 1.5vw, 1.25rem);
  background: white;
  text-align: left;
}

.selectedCard {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 1px var(--color-primary);
}

.tripDetails {
  margin-top: var(--space-md);
  background: #f8fbfa;
}

.legChoice {
  display: flex;
  gap: var(--space-md);
  border: 0;
  padding: 0;
  margin: var(--space-md) 0;
}

.legChoice label,
.acceptParking {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 2.75rem;
}

.estimateBox {
  margin: var(--space-md) 0;
  padding: var(--space-md);
  border-left: 4px solid var(--color-primary);
  border-radius: 0.35rem;
  background: #eef7f3;
}

.estimateBox h4,
.estimateBox p {
  margin: 0 0 0.35rem;
}

.acceptanceBox {
  margin: var(--space-md) 0;
  padding: var(--space-md);
  border: 1px solid #74a58d;
  border-radius: 0.35rem;
  background: #f4faf7;
  color: #315b48;
}

.disclaimer {
  color: var(--color-muted);
  font-size: 0.85rem;
}

.resultCard h3,
.resultCard p {
  margin-top: 0;
}

.availability {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-sm);
  margin: var(--space-sm) 0;
}

.availability strong {
  border-radius: 999px;
  background: #eef7f3;
  padding: 0.35rem 0.75rem;
  color: var(--color-primary);
  font-size: 0.9rem;
}

.user {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-md);
  width: 100%;
  margin-top: var(--space-md);
  font-size: 0.9rem;
}

@media (min-width: 40rem) {
  .searchPanel {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
  }

  .searchPanel > .results {
    grid-column: 1;
    margin-top: 0;
  }

  .searchPanel > .publishedTrips {
    grid-column: 1 / -1;
    margin-top: 0;
  }

  .searchPanel.hasSearchResults > .publishedTrips {
    grid-column: 2;
  }

  .publishForm {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: end;
  }
}

@media (max-width: 40rem) {
  .row {
    grid-template-columns: 1fr;
  }

  .tabs {
    gap: 0.15rem;
  }

  .tab {
    font-size: 0.82rem;
  }

  .pagination {
    gap: var(--space-sm);
  }

  .pagination button {
    flex: 1 1 7rem;
  }
}

.checking {
  color: var(--color-muted);
}

.ok {
  color: var(--color-ok);
}

.error {
  color: var(--color-error);
}
</style>
