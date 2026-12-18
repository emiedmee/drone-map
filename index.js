/*
 * -------------------------------------------------------
 *  Specifications for converting between Leaflet and KML
 * -------------------------------------------------------
 * 
 * Shapes for Flight zones, Contingency zones and Buffer zones are in 3 separate layer groups.
 * Each [layer group] will be converted to a Document in KML.
 * The Document.name in KML will indicate it are Flight zones, Contingency zones or Buffer zones.
 * All 3 Documents will be contained in a parent Document.
 * The 3 Documents contain their own used styles, the parent Document should contain no styles.
 * 
 * [Name] of a shape is in the shape.options for Leaflet and in the Placemark.name for KML.
 * 
 * [Style] options of a shape are converted to simplestyle-spec and added to ExtendedData in KML.
 * When converting back to Leaflet, this can be ignored because the layer styles are already defined.
 * 
 * The [altitudeMode] and [extrude] options are set on geometries in KML when converting to KML.
 * When converting back to Leaflet, one of each should be taken to detect these settings.
 * 
 * [Heights] are added to the coordinates when converting to KML (coordinate format: lng,lat,alt).
 * When converting back to Leaflet, one coordinate of each zone group should be taken to
 * detect the height settings for the zone groups, because all heights in a zone group are the same.
 * When there is no height detected, the height should be set to 0.
 * 
 * [Offsets] are set/updated when updating a flight zone shape and generating new buffer shapes.
 * They are saved in the shape.options for Leaflet and in the ExtendedData in KML.
 * When converting back to Leaflet, one offset for each zone groups should be taken
 * to detect the offset settings for the zone groups.
 * 
 * Leaflet [Circle] is converted to a polygon when converting to KML.
 * The [radius] and [center] coordinates of the circle will be added to ExtendedData in KML.
 * When converting back to Leaflet, if a radius and center is present in ExtendedData,
 * this means this polygon is in fact a circle.
 * 
 * Leaflet [Rectangle] will be converted to polygon in KML.
 * When converting back to Leaflet, it will stay a polygon, but this is fine.
 */

const DEFAULT_fileName = "flight plan";
const DEFAULT_fileType = "kml";
const DEFAULT_extendToGround = true;
const DEFAULT_altitudeMode = "relativeToGround";
const DEFAULT_heightFlight = 60;
const DEFAULT_heightContingency = 90;
const DEFAULT_heightBuffer = 120;
const DEFAULT_widthContingency = 50;
const DEFAULT_widthBuffer = 50;

const ALTITUDE_MODES = [
  "absolute",
  "relativeToGround",
  "clampToGround",
  "relativeToSeaFloor",
  "clampToSeaFloor",
  "mixed"
];
const ALTITUDE_TEXTS = [
  "Absolute",
  "Relative ground",
  "Clamp ground",
  "Relative sea",
  "Clamp sea",
  "Mixed"
];

const SETTINGS = {
  /**
   * Name of file when exporting.
   * @type {String}
   */
  fileName: DEFAULT_fileName,

  /**
   * File type to export.
   * @type {"kml" | "kmz"}
   */
  fileType: DEFAULT_fileType,

  // When converting to KML
  /**
   * Extend outline-fill to be drawn to the ground or not.
   * @type {Boolean}
   */
  extendToGround: DEFAULT_extendToGround,
  /**
   * Reference of flight zone height value
   * @type {"absolute" | "relativeToGround" | "clampToGround" | "relativeToSeaFloor" | "clampToSeaFloor"}
   */
  altitudeModeFlight: DEFAULT_altitudeMode,
  /**
   * Reference of contingency zone height value
   * @type {"absolute" | "relativeToGround" | "clampToGround" | "relativeToSeaFloor" | "clampToSeaFloor"}
   */
  altitudeModeContingency: DEFAULT_altitudeMode,
  /**
   * Reference of buffer zone height values
   * @type {"absolute" | "relativeToGround" | "clampToGround" | "relativeToSeaFloor" | "clampToSeaFloor"}
   */
  altitudeModeBuffer: DEFAULT_altitudeMode,
  /**
   * Reference of height values
   * @type {"absolute" | "relativeToGround" | "clampToGround" | "relativeToSeaFloor" | "clampToSeaFloor" | "mixed"}
   */
  altitudeMode: DEFAULT_altitudeMode,

  // When converting to GeoJson
  /**
   * Height of the flight zone (meters).
   * @type {Number}
   */
  heightFlight: DEFAULT_heightFlight,
  /**
   * Height of the contingency zone (meters).
   * @type {Number}
   */
  heightContingency: DEFAULT_heightContingency,
  /**
   * Height of the buffer zone (meters).
   * @type {Number}
   */
  heightBuffer: DEFAULT_heightBuffer,

  // When drawing
  /**
   * Width of the contingency zone (meters).
   * The distance from the edge of the flight zone to the edge of the contingency zone.
   * @example radiusContingencyZone = radiusFlightZone + widthContingency // For a Circle
   * @type {Number}
   */
  widthContingency: DEFAULT_widthContingency,
  /**
   * Width of the buffer zone (meters).
   * The distance from the edge of the contingency zone to the edge of the buffer zone.
   * @example radiusBufferZone = radiusFlightZone + widthContingency + widthBuffer // For a Circle
   * @type {Number}
   */
  widthBuffer: DEFAULT_widthBuffer,
};

var _drawingMode = false;
var _measuringMode = false;

/**************************************************/

const GEOZONE_URL = "https://services3.arcgis.com/om3vWi08kAyoBbj3/ArcGIS/rest/services/Geozone_validated_Prod/FeatureServer/0/query?&f=geojson&outFields=*&returnGeometry=true&returnExceededLimitFeatures=true&" + encode("where", "status='validated'") + "&orderByFields=Shape__Area";
// Shape__Area%2Cname%2Ccode%2ClowerAltitudeUnit%2CupperAltitudeUnit%2ClowerAltitudeReference%2CupperAltitudeReference%2CTimeField%2ClowerLimit%2CupperLimit%2Ccategories%2CwrittenStartTimeGeneral%2CwrittenEndTimeGeneral
const NOTAM_URL = "https://services3.arcgis.com/om3vWi08kAyoBbj3/ArcGIS/rest/services/Geozone_Notam_View_Prod/FeatureServer/0/query?&f=json&outFields=*&returnGeometry=false&returnExceededLimitFeatures=true&orderByFields=activityStart DESC&" + encode("where", "status='validated' AND last_version='yes'");
// notamId%2Cfir%2Clocation%2CactivityStart%2CvalidityEnd%2Cschedule%2ClowerLimit%2ClowerLimitUnit%2CupperLimit%2CupperLimitUnit%2ClowerLimitRef%2CupperLimitRef%2CnotamText

// https://statbel.fgov.be/nl/open-data/datalab-grid-van-de-bevolking-met-cellen-van-variabele-grootte
const POPULATION_DENSITY_URL = "https://services9.arcgis.com/AxvKXHgzoNemvsVh/ArcGIS/rest/services/Variable_cell_grid_2024_WFL1/FeatureServer/1/query?f=geojson&outFields=ms_pop,pop_dens&returnGeometry=true&returnExceededLimitFeatures=true&" + encode("where", "1=1");

const RAILWAY_URL = "https://opendata.infrabel.be/api/explore/v2.1/catalog/datasets/lijnsecties/exports/geojson";

const OVERPASS_URLS = [
  "https://overpass-api.de/api/interpreter", // 2 servers, each 16 physical cores, 128 GB RAM, NVME-SSD
  "https://maps.vk.com/osm/tools/overpass/api", // 2 servers with 56 physical cores, 384 GB RAM, SSD each
  "https://overpass.private.coffee/api/interpreter", // 4 servers with 20 cores, 256 GB RAM, SSD each
  "https://ovp.dresel.systems/api/interpreter", // 4 CPU cores, 24 GB RAM, SSD (shared by all regions) | Limit of 4 parallel queries per IP address, queries up to 16 GB RAM
];
// var OVERPASS_URL_OFFSET = Math.floor(Math.random() * 4);
var OVERPASS_URL_OFFSET = 0;

// Cache time in: hours
const NOTAM_DATASET_NAME = "notams";
const NOTAM_CACHE_TIME = 6; // 6 hours
const GEOZONE_DATASET_NAME = "geozones";
const GEOZONE_CACHE_TIME = 6; // 6 hours
const RAILWAY_DATASET_NAME = "railways";
const RAILWAY_CACHE_TIME = 2190; // 3 months
const HIGH_VOLTAGE_LINE_DATASET_NAME = "high-voltage-lines";
const HIGH_VOLTAGE_LINE_CACHE_TIME = 8760; // 2 months (1460) --> 12 months
const CELL_TOWER_DATASET_NAME = "cell-towers";
const CELL_TOWER_CACHE_TIME = 8760; // 1 month (730) --> 12 months
const WIND_TURBINE_DATASET_NAME = "wind-turbines";
const WIND_TURBINE_CACHE_TIME = 8760; // 3 months (2190) --> 12 months
const OBSTACLES_DATASET_NAME = "obstacles";
const OBSTACLES_CACHE_TIME = 8760; // 3 months (2190) --> 12 months
const LOCATION_NAME_DATASET_NAME = "location-names";
const LOCATION_NAME_CACHE_TIME = 8760; // 6 months (4380) --> 12 months
const POPULATION_DENSITY_DATASET_NAME = "population-density";
const POPULATION_DENSITY_CACHE_TIME = 4380; // 6 months

const PREFERRED_UNIT = "m"; // Options: ft, m

const RAILWAY_FIX = {
  // Gent - Brugge
  "1953": "50D",
  "1969": "50A",
  "2045": "50A",
  "2047": "50D OR 350A", // 50D OR 350A ?
  "2044": "50A",
  "2046": "50A",
  "2020": "50D", // 50D OR 350A ?
  "2037": "50A",
  "2021": "50D",

  // Zedelgem - Lichtervelde
  "893": "66",

  // Lessines - Ollignies
  "1956": "87",
  "1957": "87",

  // Saint-Ghislain - Villerot
  "1977": "100",
  "1978": "100",
  "1979": "100",

  // Mont-sur-Marchienne - Hourpes
  "2032": "130A",

  // Athus
  "2009": "165/1",
  "2010": "165/1",
  "2013": "165/3",
  "2014": "165/3",
  "2015": "165/3",
  "2011": "167",
  "2012": "167",

  // Hasselt
  "1936": "21A",
  "1937": "21A",
  "2041": "35",
  "2042": "35",

  // Tessenderlo
  "1961": "218",

  // Vertrijk - Ezemaal
  "1970": "36",

  // Ottignies - La Hulpe
  "2031": "161D",
  "2003": "161",
  "2058": "161A",

  // Nivelles - Linkebeek
  "2026": "124",
  "2025": "124",
  "2027": "124D",
  "2024": "124",
  "2023": "124",

  // Halle - Linkebeek
  "1966": "26",

  // Denderleeuw - Brussel-Zuid
  "1945": "50A",
  "1942": "50C",
  "1944": "50A",
  "1941": "50C",
  "1946": "50A",
  "2043": "50C",

  // Vorst-Rijtuigen
  "1955": "96B",
  "1959": "96B",

  // Schaarbeek
  "1214": "36",
  "1986": "26",
  "1987": "26",
  "1988": "26B",
  "1989": "26B",

  // Mechelen
  "909": "25",
  "1990": "25N",
  "1991": "25N",
  "1992": "25N",

  // Antwerpen-Berchem
  "1964": "27A",
  "1965": "27A",

  // Antwerpen-Haven
  "1998": "27M/2",
  "1999": "27M/2",
  "1993": "27M/",
  "1943": "10",
  "1974": "211",
  "1972": "211C",
  "1975": "211",
  "1976": "211C",
  "1983": "211",
  "1981": "211C",
  "1982": "211C",
  "1980": "211",
  "2016": "11",
  "2017": "11",
  "748": "11A",
};
const RAILWAY_DELETE = {
  // Y.Oost Driehoek Ledeberg - TW Melle
  "192": "192",
  "1958": "1958",

  // Zeebrugge-Dorp
  "1997": "1997",
  "1994": "1994",
  "1996": "1996",

  // Bundel Pelikaan
  "2053": "2053",
  "2054": "2054",
  "2055": "2055",
  "2056": "2056",
  "2057": "2057",

  // Bundel Ramskapelle
  "2050": "2050",
  "2049": "2049",
  "2048": "2048",
  "2051": "2051",
  "2052": "2052",

  // Monceau
  "175": "175",
  "2006": "2006",
  "294": "294",

  // Châtelet
  "1984": "1984",

  // Jemeppe-Sur-Sambre
  "2007": "2007",

  // Liège
  "2002": "2002",

  // Angleur
  "2029": "2029",

  // Kinkempois
  "1875": "1875",

  // Lanaken
  "1165": "1165",

  // Hasselt
  "1967": "1967",
  "1968": "1968",
  "2022": "2022",
  "2030": "2030",

  // Leuven
  "2001": "2001",
  "2038": "2038",
  "2039": "2039",
  "2040": "2040",

  // Nivelles - Linkebeek
  "56": "56",
  "2028": "2028",

  // Schaarbeek
  "1985": "1985",
  "1973": "1973",
  "1962": "1962",
  "1963": "1963",

  // Antwerpen-Haven
  "2004": "2004",
  "2005": "2005",
  "1995": "1995",
  "2000": "2000",
  "2008": "2008",
};


/*
 ***********************************
 *         TYPE DEFINITIONS        *
 ***********************************
 */

// GeoJson
/**
 * @typedef {{
 *  type: "Point",
 *  coordinates: Array<Number>,
 * }} Point
 */

/**
 * @typedef {{
 *  type: "LineString",
 *  coordinates: Array<Array<Number>>,
 * }} LineString
 */

/**
 * @typedef {{
 *  type: "Polygon",
 *  coordinates: Array<Array<Array<Number>>>,
 * }} Polygon
 */

/**
 * @typedef {{
 *  type: "MultiPoint",
 *  coordinates: Array<Array<Number>>,
 * }} MultiPoint
 */

/**
 * @typedef {{
 *  type: "MultiLineString",
 *  coordinates: Array<Array<Array<Number>>>,
 * }} MultiLineString
 */

/**
 * @typedef {{
 *  type: "MultiPolygon",
 *  coordinates: Array<Array<Array<Array<Number>>>>,
 * }} MultiPolygon
 */

/**
 * @typedef {{
 *  type: "Feature",
 *  geometry: Point | LineString | Polygon | MultiPoint | MultiLineString | MultiPolygon,
 *  properties: Object,
 * }} Feature
 */

/**
 * @typedef {{
 *  type: "FeatureCollection",
 *  features: Array<Feature>,
 * }} FeatureCollection
 */

// IndexedDB
/**
 * @typedef {{
 *  name: String,
 *  validFrom: Number,
 *  validUntil: Number,
 *  value: Object,
 * }} Dataset
 */

// NOTAMS
/**
 * @typedef {{
 *  attributes: Object,
 * }} NotamsFeature
 */

/**
 * @typedef {{
 *  alias: String,
 *  defaultValue: any,
 *  domain: any,
 *  length: Number,
 *  name: String,
 *  sqlType: String,
 *  type: String,
 * }} NotamsField
 */

/**
 * @typedef {{
 *  features: Array<NotamsFeature>,
 *  fields: Array<NotamsField>,
 *  globalIdFieldName: String,
 *  objectIdFieldName: String,
 *  uniqueIdField: Object,
 * }} NotamsResponse
 */


/*
 ***********************************
 *      CONVERSION FUNCTIONS       *
 ***********************************
 */

// 1 foot = 0.3048 metres
/**
 * @param {Number} ft
 */
function ft2m(ft) {
  return ft * 0.3048;
}
/**
 * @param {Number} m
 */
function m2ft(m) {
  return m / 0.3048;
}

// 1 nautical mile = 1.852 kilometres
/**
 * @param {Number} nm
 */
function nm2km(nm) {
  return nm * 1.852;
}
/**
 * @param {Number} km
 */
function km2nm(km) {
  return km / 1.852;
}

// flight levels = hectofeet
/**
 * @param {Number} fl
 */
function fl2ft(fl) {
  return fl * 100;
}
/**
 * @param {Number} ft
 */
function ft2fl(ft) {
  return ft / 100;
}

/**
 * Function to URI encode a url parameter.
 * 
 * @param {String} key
 * @param {String} value
 * @returns "key=value"
 */
function encode(key, value) {
  return `${key}=${encodeURIComponent(value)}`
}


/*
 ***********************************
 *         LINKED FEATURES         *
 ***********************************
 */

/*
 * These classes override the default Leaflet.Editable classes
 * and allow for 1 shape to have 3 map layers (flight, contingency and buffer zone)
 */

// These must be defined before map is created
L.PolylineLinked = L.Polyline.extend({
  initialize: function (latlngs, options) {
    L.setOptions(this, options);
    L.Polyline.prototype.initialize.call(this, latlngs, options);

    // Add reference to the layers for the buffer features
    this.contingencyLayer = (options && options.contingencyLayer) ? options.contingencyLayer : contingencyZoneLayer;
    this.bufferLayer = (options && options.bufferLayer) ? options.bufferLayer : bufferZoneLayer;

    // Create buffer features
    this.contingency = L.polygon([]).addTo(this.contingencyLayer);
    this.buffer = L.polygon([]).addTo(this.bufferLayer);

    // Add reference to the buffer features pointing to this feature
    this.contingency.parent = this;
    this.buffer.parent = this;

    // Set styles
    this.setStyle(styleFlightZone);
    this.contingency.setStyle(styleContingencyZone);
    this.buffer.setStyle(styleBufferZone);

    // Don't fill line
    this.setStyle({ fill: false });
  },

  onAdd: function (_map) {
    L.Polyline.prototype.onAdd.call(this, _map);
    return this.redraw();
  },

  removeFrom: function (_map) {
    // Remove buffer features
    this.contingency.removeFrom(this.contingencyLayer);
    this.buffer.removeFrom(this.bufferLayer);

    return L.Polyline.prototype.removeFrom.call(this, _map);
  },

  redraw: function () {
    // Update names once
    if (this.options && !this.options.name) {
      this.options.name = "Flight zone " + this._leaflet_id;
      this.contingency.options.name = "Contingency zone " + this._leaflet_id;
      this.buffer.options.name = "Buffer zone " + this._leaflet_id;
    }

    // Update contingency zone
    var newContingency = createBuffer(this, SETTINGS.widthContingency);
    this.contingency.setLatLngs(newContingency.getLatLngs());

    // Update buffer zone
    var newBuffer = createBuffer(this, SETTINGS.widthContingency + SETTINGS.widthBuffer);
    this.buffer.setLatLngs(newBuffer.getLatLngs());

    // Add any custom options from the created buffers to the buffer features
    Object.assign(this.contingency.options, newContingency.options);
    Object.assign(this.buffer.options, newBuffer.options);

    return L.Polyline.prototype.redraw.call(this);
  },
});

L.PolygonLinked = L.Polygon.extend({
  initialize: function (latlngs, options) {
    L.setOptions(this, options);
    L.Polygon.prototype.initialize.call(this, latlngs, options);

    // Add reference to the layers for the buffer features
    this.contingencyLayer = (options && options.contingencyLayer) ? options.contingencyLayer : contingencyZoneLayer;
    this.bufferLayer = (options && options.bufferLayer) ? options.bufferLayer : bufferZoneLayer;

    // Create buffer features
    this.contingency = L.polygon([]).addTo(this.contingencyLayer);
    this.buffer = L.polygon([]).addTo(this.bufferLayer);

    // Add reference to the buffer features pointing to this feature
    this.contingency.parent = this;
    this.buffer.parent = this;

    // Set styles
    this.setStyle(styleFlightZone);
    this.contingency.setStyle(styleContingencyZone);
    this.buffer.setStyle(styleBufferZone);
  },

  onAdd: function (_map) {
    L.Polygon.prototype.onAdd.call(this, _map);
    return this.redraw();
  },

  removeFrom: function (_map) {
    // Remove buffer features
    this.contingency.removeFrom(this.contingencyLayer);
    this.buffer.removeFrom(this.bufferLayer);

    return L.Polygon.prototype.removeFrom.call(this, _map);
  },

  redraw: function () {
    // Update names once
    if (this.options && !this.options.name) {
      this.options.name = "Flight zone " + this._leaflet_id;
      this.contingency.options.name = "Contingency zone " + this._leaflet_id;
      this.buffer.options.name = "Buffer zone " + this._leaflet_id;
    }

    // Update contingency zone
    var newContingency = createBuffer(this, SETTINGS.widthContingency);
    this.contingency.setLatLngs(newContingency.getLatLngs());

    // Update buffer zone
    var newBuffer = createBuffer(this, SETTINGS.widthContingency + SETTINGS.widthBuffer);
    this.buffer.setLatLngs(newBuffer.getLatLngs());

    // Add any custom options from the created buffers to the buffer features
    Object.assign(this.contingency.options, newContingency.options);
    Object.assign(this.buffer.options, newBuffer.options);

    return L.Polygon.prototype.redraw.call(this);
  },
});

L.RectangleLinked = L.Rectangle.extend({
  initialize: function (latlngs, options) {
    L.setOptions(this, options);
    L.Rectangle.prototype.initialize.call(this, latlngs, options);

    // Add reference to the layers for the buffer features
    this.contingencyLayer = (options && options.contingencyLayer) ? options.contingencyLayer : contingencyZoneLayer;
    this.bufferLayer = (options && options.bufferLayer) ? options.bufferLayer : bufferZoneLayer;

    // Create buffer features
    this.contingency = L.polygon([]).addTo(this.contingencyLayer);
    this.buffer = L.polygon([]).addTo(this.bufferLayer);

    // Add reference to the buffer features pointing to this feature
    this.contingency.parent = this;
    this.buffer.parent = this;

    // Set styles
    this.setStyle(styleFlightZone);
    this.contingency.setStyle(styleContingencyZone);
    this.buffer.setStyle(styleBufferZone);
  },

  onAdd: function (_map) {
    L.Rectangle.prototype.onAdd.call(this, _map);
    return this.redraw();
  },

  removeFrom: function (_map) {
    // Remove buffer features
    this.contingency.removeFrom(this.contingencyLayer);
    this.buffer.removeFrom(this.bufferLayer);

    return L.Rectangle.prototype.removeFrom.call(this, _map);
  },

  redraw: function () {
    // Update names once
    if (this.options && !this.options.name) {
      this.options.name = "Flight zone " + this._leaflet_id;
      this.contingency.options.name = "Contingency zone " + this._leaflet_id;
      this.buffer.options.name = "Buffer zone " + this._leaflet_id;
    }

    // Update contingency zone
    var newContingency = createBuffer(this, SETTINGS.widthContingency);
    this.contingency.setLatLngs(newContingency.getLatLngs());

    // Update buffer zone
    var newBuffer = createBuffer(this, SETTINGS.widthContingency + SETTINGS.widthBuffer);
    this.buffer.setLatLngs(newBuffer.getLatLngs());

    // Add any custom options from the created buffers to the buffer features
    Object.assign(this.contingency.options, newContingency.options);
    Object.assign(this.buffer.options, newBuffer.options);

    return L.Rectangle.prototype.redraw.call(this);
  },
});

L.CircleLinked = L.Circle.extend({
  initialize: function (latlngs, options) {
    L.setOptions(this, options);
    L.Circle.prototype.initialize.call(this, latlngs, options);

    // Add reference to the layers for the buffer features
    this.contingencyLayer = (options && options.contingencyLayer) ? options.contingencyLayer : contingencyZoneLayer;
    this.bufferLayer = (options && options.bufferLayer) ? options.bufferLayer : bufferZoneLayer;

    // Create buffer features
    this.contingency = L.circle([0, 0], { radius: 0 }).addTo(this.contingencyLayer);
    this.buffer = L.circle([0, 0], { radius: 0 }).addTo(this.bufferLayer);

    // Add reference to the buffer features pointing to this feature
    this.contingency.parent = this;
    this.buffer.parent = this;

    // Set styles
    this.setStyle(styleFlightZone);
    this.contingency.setStyle(styleContingencyZone);
    this.buffer.setStyle(styleBufferZone);
  },

  onAdd: function (_map) {
    L.Circle.prototype.onAdd.call(this, _map);
    return this.redraw();
  },

  removeFrom: function (_map) {
    // Remove buffer features
    this.contingency.removeFrom(this.contingencyLayer);
    this.buffer.removeFrom(this.bufferLayer);

    return L.Circle.prototype.removeFrom.call(this, _map);
  },

  redraw: function () {
    // Update names once
    if (this.options && !this.options.name) {
      this.options.name = "Flight zone " + this._leaflet_id;
      this.contingency.options.name = "Contingency zone " + this._leaflet_id;
      this.buffer.options.name = "Buffer zone " + this._leaflet_id;
    }

    // Update contingency zone
    var newContingency = createBuffer(this, SETTINGS.widthContingency);
    this.contingency.setLatLng(newContingency.getLatLng());
    this.contingency.setRadius(newContingency.getRadius());

    // Update buffer zone
    var newBuffer = createBuffer(this, SETTINGS.widthContingency + SETTINGS.widthBuffer);
    this.buffer.setLatLng(newBuffer.getLatLng());
    this.buffer.setRadius(newBuffer.getRadius());

    // Add any custom options from the created buffers to the buffer features
    Object.assign(this.contingency.options, newContingency.options);
    Object.assign(this.buffer.options, newBuffer.options);

    return L.Circle.prototype.redraw.call(this);
  },
});


/*
 ***********************************
 *        CIRCLE EXTENSION         *
 ***********************************
 */

/**
 * @see https://github.com/geoman-io/leaflet-geoman/blob/master/src/js/helpers/index.js
 * @param {L.LatLng} latlng coordinate
 * @param {Number} brng Current bearing/rotation at this coordinate
 * @param {Number} dist Distance to this point
 * @returns {L.LatLng}
*/
function destinationVincenty(latlng, brng, dist) {
  // Code from https://stackoverflow.com/a/24153998/8283938
  // rewritten to work with leaflet
  const VincentyConstants = {
    a: 6378137,
    b: 6356752.3142,
    f: 1 / 298.257223563
  };

  const { a, b, f } = VincentyConstants;
  const lon1 = latlng.lng;
  const lat1 = latlng.lat;
  const s = dist;
  const pi = Math.PI;
  const alpha1 = brng * pi / 180; // converts brng degrees to radius
  const sinAlpha1 = Math.sin(alpha1);
  const cosAlpha1 = Math.cos(alpha1);
  const tanU1 = (1 - f) * Math.tan((lat1 * pi) / 180 /* converts lat1 degrees to radius */);
  const cosU1 = 1 / Math.sqrt(1 + tanU1 * tanU1);
  const sinU1 = tanU1 * cosU1;
  const sigma1 = Math.atan2(tanU1, cosAlpha1);
  const sinAlpha = cosU1 * sinAlpha1;
  const cosSqAlpha = 1 - sinAlpha * sinAlpha;
  const uSq = (cosSqAlpha * (a * a - b * b)) / (b * b);
  const A = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
  const B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
  let sigma = s / (b * A);
  let sigmaP = 2 * Math.PI;

  let cos2SigmaM;
  let sinSigma;
  let cosSigma;
  while (Math.abs(sigma - sigmaP) > 1e-12) {
    cos2SigmaM = Math.cos(2 * sigma1 + sigma);
    sinSigma = Math.sin(sigma);
    cosSigma = Math.cos(sigma);
    const deltaSigma = (
      B *
      sinSigma *
      (cos2SigmaM +
        (B / 4) *
        (cosSigma *
          (-1 + 2 * cos2SigmaM * cos2SigmaM) -
          (B / 6) *
          cos2SigmaM *
          (-3 + 4 * sinSigma * sinSigma) *
          (-3 + 4 * cos2SigmaM * cos2SigmaM)
        )
      )
    );
    sigmaP = sigma;
    sigma = s / (b * A) + deltaSigma;
  }
  const tmp = sinU1 * sinSigma - cosU1 * cosSigma * cosAlpha1;
  const lat2 = Math.atan2(
    sinU1 * cosSigma + cosU1 * sinSigma * cosAlpha1,
    (1 - f) * Math.sqrt(sinAlpha * sinAlpha + tmp * tmp)
  );
  const lambda = Math.atan2(
    sinSigma * sinAlpha1,
    cosU1 * cosSigma - sinU1 * sinSigma * cosAlpha1
  );
  const C = (f / 16) * cosSqAlpha * (4 + f * (4 - 3 * cosSqAlpha));
  const lam = (
    lambda -
    (1 - C) *
    f *
    sinAlpha *
    (sigma +
      C *
      sinSigma *
      (cos2SigmaM +
        C *
        cosSigma *
        (-1 + 2 * cos2SigmaM * cos2SigmaM)
      )
    )
  );
  // const revAz = Math.atan2(sinAlpha, -tmp);  // final bearing
  const lng_lamFunc = lon1 + (lam * 180) / pi; // converts lam radius to degrees
  const lat_lat2a = (lat2 * 180) / pi; // converts lat2a radius to degrees

  return L.latLng(lat_lat2a, lng_lamFunc);
}

/**
 * Create a geodesic polygon representation for a circle.
 * 
 * @see https://github.com/geoman-io/leaflet-geoman/blob/master/src/js/helpers/index.js
 * @param {L.LatLng} origin Center of the circle
 * @param {Number} radius Radius of the circle
 * @param {Number} sides Number of sides to use for converting the circle
 * @param {Number} rotation Used to offset the rotation, noticable when number of sides is low
 * @returns {Array<L.LatLng>}
 */
function createGeodesicPolygon(origin, radius, sides, rotation) {
  let angle;
  let newLatLng;
  let geomPoint;
  const points = [];

  for (let i = 0; i < sides; i += 1) {
    angle = (i * 360 / sides) + rotation;
    newLatLng = destinationVincenty(origin, angle, radius);
    geomPoint = L.latLng(newLatLng.lat, newLatLng.lng);
    points.push(geomPoint);
  }

  return points;
}

L.Circle.include({
  /**
   * Convert a Circle to a Polygon with a certain number of sides.
   * 
   * @see https://github.com/geoman-io/leaflet-geoman/blob/master/src/js/L.PM.Utils.js
   * @param {Number} sides number of sides, higher = smoother
   * @returns 
   */
  toPolygon: function (sides = 60) {
    const origin = this.getLatLng();
    const radius = this.getRadius();
    const polys = createGeodesicPolygon(origin, radius, sides, 0); // these are the points that make up the circle
    const polygon = [];
    for (let i = 0; i < polys.length; i += 1) {
      const geometry = [polys[i].lat, polys[i].lng];
      polygon.push(geometry);
    }
    return L.polygon(polygon, this.options);
  },

  toGeoJSON: function (precision) {
    var polygon = this.toPolygon(360);
    return polygon.toGeoJSON(precision);
  },
});


/*
 ***********************************
 *       MAP LAYER RENDERING       *
 ***********************************
 */

/*
 * Properties that are numbers (weight, opacity, fillOpacity) MUST be entered as numbers, without quotes!
 */

// Create styles for GeoJSON layers
const styleFlightZone = {
  fill: true,
  fillColor: "#33ff33", // #33ff33
  fillOpacity: 0.5,

  stroke: true,
  color: "#33ff33", // #33ff33
  weight: 3,
};
const styleContingencyZone = {
  fill: true,
  fillColor: "#ffff00", // #ffff00
  fillOpacity: 0.25,

  stroke: true,
  color: "#ffff00", // #ffff00
  weight: 3,
};
const styleBufferZone = {
  fill: true,
  fillColor: "#ff0000", // #ff0000
  fillOpacity: 0.5,

  stroke: true,
  color: "#ff0000", // #ff0000
  weight: 3,
};

const styleGeozoneActive = {
  fill: true,
  fillColor: "#ed5151", // #ed5151
  fillOpacity: "calc(126/255)",

  stroke: false,
};
const styleGeozoneBecomeActive = {
  fill: true,
  fillColor: "#ffff00", // #ffff00
  fillOpacity: "calc(131/255)",

  stroke: false,
};
const styleGeozoneNonActive = {
  fill: false,

  stroke: true,
  color: "#ff0000", // #ff0000
  weight: 0.75,
  dashArray: "4",
};
const styleNotamGeozone = {
  fill: true,
  fillColor: "#1db9de", // #1db9de

  stroke: true,
  color: "#0e718a", // #0e718a
  weight: 2,
  radius: 8,
};
const styleRailway = {
  fill: false,

  stroke: true,
  color: "#ff0000", // #ff0000
  weight: 3,
};
const styleHighVoltageLine = {
  fill: false,

  stroke: true,
  color: "#0000cc", // #0000cc
  weight: 2,

  renderer: L.canvas(),
};
const styleCellTower = {
  fill: true,
  fillColor: "#ff7800", // #ff7800
  fillOpacity: 0.8,

  stroke: true,
  color: "#000000", // #000000
  opacity: 1,
  weight: 1,
  radius: 8,

  renderer: L.canvas(),
};
const styleWindTurbine = {
  fill: true,
  fillColor: "#cccccc", // #cccccc
  fillOpacity: 0.8,

  stroke: true,
  color: "#000000", // #000000
  opacity: 1,
  weight: 1,
  radius: 8,

  renderer: L.canvas(),
};
const styleObstacle = {
  fill: true,
  fillColor: "#555555", // #555555
  fillOpacity: 0.8,

  stroke: true,
  color: "#000000", // 000000
  opacity: 1,
  weight: 1,
  radius: 8,

  renderer: L.canvas(),
};
const stylePopulationDensityBase = {
  fill: true,
  fillColor: "#f2f0f7", // #f2f0f7
  fillOpacity: 0.8,

  stroke: true,
  color: "#6e6e6e", // #6e6e6e
  opacity: 1,
  weight: 0.5,

  renderer: L.canvas(),
};

const styleHighlight = {
  stroke: true,
  color: "#6699ff", // #6699ff
  opacity: 1,
  weight: 4,
};

function cannotShowPopup() {
  return _drawingMode || _measuringMode;
}

// var someLayer = L.GeoJSON(geoJsonFeatureData, {
//   filter: whether to show a feature or not
//   style: for general styling of the features
//   onEachFeature: for attaching events and popups
//   pointToLayer: for adding a custom marker
// });

// Functions to render Geozone features
/* filterGeozone(feature) */
/**
 * @param {Feature} feature
 */
function filterGeozone(feature) {
  if (feature.properties) {
    const props = feature.properties;

    // Filter out geozones with lower limit above 410 ft / 125 m
    /**
     * The attributes "lowerLimit" and "upperLimit" seem to always be in "meter",
     *  despite the "lowerAltitudeUnit" and "upperAltitudeUnit" being "ft" most of the times.
     * In the code of https://apps.geocortex.com/webviewer/?app=1062438763fd493699b4857b9872c6c4&locale=en (https://map.droneguide.be/)
     *  they do a hard-coded conversion from meter to feet, regardless of the unit.
     */
    if (props.lowerLimit <= 125) { // m
      return true;
    }
  }

  return false;
}
/* styleGeozone(feature) */
/**
 * @param {Feature} geozone
 */
function renderGeoZone(geozone) {
  // script return the correct symbology for the geozones
  const props = geozone.properties;

  // get the feature fields - and their split list
  var d = props.TimeField;
  var s = null;
  if (d)
    s = d.split(";");

  var startingPoint = props.writtenStartTimeGeneral;
  if (startingPoint == null || startingPoint.length == 0)
    startingPoint = "000000";
  var sP_split = startingPoint.split(";");

  var endingPoint = props.writtenEndTimeGeneral;
  if (endingPoint == null || endingPoint.length == 0)
    endingPoint = "235959";
  var eP_split = endingPoint.split(";");

  // get the "now" time (utc) in all its necessary form
  var now = new Date();

  var hour = now.getUTCHours();
  if (hour < 10)
    hour = 0 + "" + hour;

  var minute = now.getUTCMinutes();
  if (minute < 10)
    minute = 0 + "" + minute;

  var second = now.getUTCSeconds();
  if (second < 10)
    second = 0 + "" + second;

  var year = now.getUTCFullYear().toString().slice(2); // remove the 20 in the year

  var month = now.getUTCMonth() + 1; // months range from 0-11
  if (month < 10)
    month = 0 + "" + month;

  var day = now.getUTCDay();
  if (day < 10)
    day = 0 + "" + day;

  var nowNumberFull = parseInt(hour + "" + minute + "" + second);
  var nowNumberWithDays = parseInt(year + "" + month + "" + day + "" + hour + "" + minute); // year + "" + month + "" + day + "/" + hour + "" + minute;

  // Param
  var countingInterval = 0;
  var intervalInWindow = false;

  // Assign the correct symbology to the geozone
  // Check if timeField is empty 
  if (d == null || d.length == 0 || d == "Non Active")
    return "Non Active";
  // check if nowTime is over the last end time
  if (nowNumberFull > parseInt(eP_split[eP_split.length - 1]))
    return "Non Active";

  // If geozone permanent: 
  // either in "large window" (Active)
  // Will get to it later in the day (Become Active)
  if (d && d == "permanent") {
    // check if nowTime is in one of the interval
    for (var sp in sP_split) {
      var sp_temp = parseInt(sP_split[sp]);
      var ep_temp = parseInt(eP_split[sp]);

      if ((sp_temp <= nowNumberFull) && (nowNumberFull <= ep_temp))
        return "Active";

      // if nowTime is bigger then the end time: "go to next interval" 
      if (nowNumberFull > ep_temp)
        countingInterval = countingInterval + 1;
    }
    // if did not reach the last end interval: "will"
    if (countingInterval < eP_split.length)
      return "Become active today";
  }

  // if the geozone has intervals
  // intervals needs to be in "large windows (sP-eP)"
  // if not : non active
  // if interval in "window" :
  // nowTime in interval: Active
  // otherwise : will become Active
  for (var k in s) {
    // get the variables
    var st = s[k];
    var begin = parseInt(st.split("-")[0]);
    var end = parseInt(st.split("-")[1]);

    var NowNumberToUseStart = nowNumberFull; // nowNumber
    if (begin > 999999) { // begin.length == 11
      NowNumberToUseStart = nowNumberWithDays;
    }
    var NowNumberToUseEnd = nowNumberFull; // nowNumber
    if (end > 999999) { // end.length == 11
      NowNumberToUseEnd = nowNumberWithDays;
    }

    // check if interval is in a window
    for (var sp in sP_split) {
      var sp_temp = parseInt(sP_split[sp]);
      var ep_temp = parseInt(eP_split[sp]);

      // the interval stops after the window starts
      // and start before the window ends
      // and is in the future
      if ((end >= sp_temp) && (begin <= ep_temp) && (nowNumberFull <= end)) {
        intervalInWindow = true;
      }

      // nowTime is in interval and window
      if ((sp_temp <= nowNumberFull && nowNumberFull <= ep_temp) && (NowNumberToUseStart >= begin && NowNumberToUseEnd <= end)) {
        return "Active";
      }
    }
  }

  // never interval in windows?
  if (!intervalInWindow)
    return "Non Active";

  return "Become active today";
}
/**
 * @param {Feature} feature
 */
function styleGeozone(feature) {
  switch (renderGeoZone(feature)) {
    case "Active": return styleGeozoneActive;
    case "Become active today": return styleGeozoneBecomeActive;
    case "Non Active": return styleGeozoneNonActive;
  }
}
/* onEachGeozone(feature, layer) */
/**
 * Convert the given height to the height value in the preferred unit.
 * 
 * @param {String} height the height
 * @param {String} unit current unit of the height
 * @returns height in the preferred unit
 */
function parseHeight(height, unit) {
  if (PREFERRED_UNIT == unit) {
    return `${parseInt(height)} ${PREFERRED_UNIT}`;
  } else {
    if (PREFERRED_UNIT == "ft") {
      if (unit == "FL") {
        return `${parseInt(fl2ft(height))} ${PREFERRED_UNIT}`;
      } else if (unit == "m") {
        return `${parseInt(m2ft(height))} ${PREFERRED_UNIT}`;
      }
    } else if (PREFERRED_UNIT == "m") {
      if (unit == "FL") {
        return `${parseInt(ft2m(fl2ft(height)))} ${PREFERRED_UNIT}`;
      } else if (unit == "ft") {
        return `${parseInt(ft2m(height))} ${PREFERRED_UNIT}`;
      }
    }
  }
}
function parseTimeField(d) {
  function sub(str, start, end, offset) {
    str = str.substring(start, end);
    str = (str - offset) % 24;
    if (str < 10)
      str = "0" + str;
    return str;
  }

  var now = new Date();
  // Hour offset to substract from UTC hours. UTC+2 => getTimezoneOffset() = -120
  var offset = now.getTimezoneOffset() / 60;

  var s = null;
  if (d)
    s = d.split(";");

  if (d == null || d.length == 0 || d == "Non Active")
    return "Non Active";

  if (d && d == "permanent")
    return "Permanent";

  var utc = [];
  var local = [];
  for (var k in s) {
    var st = s[k];
    var begin = st.split("-")[0];
    var end = st.split("-")[1];
    utc.push(`${sub(begin, 0, 2, 0)}:${begin.substring(2, 4)}-${sub(end, 0, 2, 0)}:${end.substring(2, 4)}`);
    local.push(`${sub(begin, 0, 2, offset)}:${begin.substring(2, 4)}-${sub(end, 0, 2, offset)}:${end.substring(2, 4)}`);
  }
  utc = "<br>&nbsp;\u2022 UTC: " + utc.join("; ");
  local = "<br>&nbsp;\u2022 Local: " + local.join("; ");
  return utc + local;
}
/**
 * @param {Object} properties properties of the Feature
 */
function popupContentGeozone(properties) {
  if (properties) {
    /*
     * The attributes "lowerLimit" and "upperLimit" seem to always be in "meter",
     *  despite the "lowerAltitudeUnit" and "upperAltitudeUnit" being "ft" most of the times.
     * In the code of https://apps.geocortex.com/webviewer/?app=1062438763fd493699b4857b9872c6c4&locale=en (https://map.droneguide.be/)
     *  they do a hard-coded conversion from meter to feet, regardless of the unit.
     *    return strings.upperLimit
     *       + ": " + Math.round($q_featureGeozone.feature.attributes[$fieldNamesZone.result.upperLimit] / 0.3048)
     *       + " " + $q_featureGeozone.feature.attributes[$fieldNamesZone.result.upperUnit]
     *       + " (" + $q_featureGeozone.feature.attributes[$fieldNamesZone.result.upperAltitudeReference] + ")";
     */

    var text = `<b>${properties.name}</b>`;
    text += `<br>Lower limit: ${parseHeight(properties.lowerLimit, "m" /* properties.lowerAltitudeUnit */)} ${properties.lowerAltitudeReference}`;
    text += `<br>Upper limit: ${parseHeight(properties.upperLimit, "m" /* properties.upperAltitudeUnit */)} ${properties.upperAltitudeReference}`;
    text += `<br>Schedule: ${parseTimeField(properties.TimeField)}`;

    return text;
  } else {
    return "";
  }
}
/**
 * @param {Feature} feature
 * @param {L.Layer} layer
 */
function onEachGeozone(feature, layer) {
  // Highlight geozone when popup is opened (when it is clicked)
  layer.on("popupopen", (e) => highlightFeature(e.target, false));
  // Remove highlight when popup is closed (when something else is clicked or the popup is closed)
  layer.on("popupclose", (e) => resetHighlight(geozoneLayer, e.target));

  // Only popup when it's allowed to show popups
  layer.on("popupopen", (e) => {
    if (cannotShowPopup()) {
      e.popup.close();
    }
  });

  // When geozone is clicked, replace popup content to include the height of the clicked location
  layer.on("click", (e) => {
    if (e.sourceTarget?.feature.properties && e.latlng) {
      const baseContent = popupContentGeozone(e.sourceTarget.feature.properties);
      e.sourceTarget.setPopupContent(baseContent);

      surfaceHeightManager.setHeightTextOnPopup(e.latlng, e.sourceTarget.getPopup());
    }
  });

  // Set default popup content
  if (feature.properties) {
    layer.bindPopup(popupContentGeozone(feature.properties));
  }
}
/* pointToLayerGeozone(point, latlng) */

// Functions to render features for Geozones activated by NOTAMS
/* filterNotamActiveGeozone(feature) */
/**
 * Get NOTAMS that are active at the current date for a geozone.
 * 
 * @param {String} geozoneName
 * @param {Date} currentDate
 */
function getActiveNotamsForGeozone(geozoneName, currentDate) {
  /** @type {NotamsFeature[]} */
  var activeNotams = [];

  if (geozoneName && currentDate && notamProcessor && notamProcessor.geozonesActiveByNotams) {
    if (Object.keys(notamProcessor.geozonesActiveByNotams).includes(geozoneName)) {
      var notams = notamProcessor.geozonesActiveByNotams[geozoneName];
      notams.forEach(notam => {
        if (notam.attributes) {
          const props = notam.attributes;

          // Change dates so the hours won't impact filtering on date
          var startDate = (new Date(props.activityStart)).setUTCHours(1, 0, 0);
          var _currentDate = currentDate.setUTCHours(2, 0, 0);
          var endDate = (new Date(props.validityEnd)).setUTCHours(3, 0, 0);

          if (startDate <= _currentDate && _currentDate <= endDate) {
            activeNotams.push(notam);
          }
        }
      });
    }
  }
  return activeNotams;
}
/**
 * @param {Feature} feature
 */
function filterNotamActiveGeozone(feature) {
  if (feature.properties && notamFutureControl) {
    const props = feature.properties;

    var activeNotams = getActiveNotamsForGeozone(props.name, notamFutureControl.getCurrentDate());
    return activeNotams.length > 0;
  }

  return false;
}
/* styleNotamActiveGeozone(feature) */
/* onEachNotamActiveGeozone(feature, layer) */
/**
 * Converts a unix timestamp to the preferred date string.
 * 
 * @param {Number} date
 * @returns UTC date string
 */
function parseNotamDate(date) {
  var _date = new Date(date);
  return _date.getUTCFullYear()
    + "/"
    + String(_date.getUTCMonth() + 1).padStart(2, "0")
    + "/"
    + String(_date.getUTCDate()).padStart(2, "0")
    + " "
    + String(_date.getUTCHours()).padStart(2, "0")
    + ":"
    + String(_date.getUTCMinutes()).padStart(2, "0");
}
/**
 * @param {Object} properties properties of the Feature
 */
function popupContentSingleNotam(properties) {
  if (properties) {
    var text = `<b>NOTAM ${properties.notamId}</b>`;
    text += `<br>Lower limit: ${parseHeight(properties.lowerLimit, properties.lowerLimitUnit)} ${properties.lowerLimitRef}`;
    text += `<br>Upper limit: ${parseHeight(properties.upperLimit, properties.upperLimitUnit)} ${properties.upperLimitRef}`;
    text += `<br>Start: ${parseNotamDate(properties.activityStart)} UTC`;
    text += `<br>End: ${parseNotamDate(properties.validityEnd)} UTC`;
    if (properties.schedule) {
      text += `<br>Schedule: ${properties.schedule}`;
    }
    text += `<br>Text: <i>${properties.notamText}</i>`;

    return text;
  } else {
    return "";
  }
}
/**
 * @param {Object} properties properties of the Feature
 */
function popupContentNotams(properties) {
  var content = popupContentGeozone(properties);

  var activeNotams = getActiveNotamsForGeozone(properties.name, notamFutureControl.getCurrentDate());
  if (activeNotams.length > 0) {
    var notamTexts = [];
    activeNotams.forEach(notam => {
      notamTexts.push(popupContentSingleNotam(notam.attributes));
    });
    content += '<div class="separator"></div>';
    content += notamTexts.join("<br>");
  }

  return content;
}
/**
 * @param {Feature} feature
 * @param {L.Layer} layer
 */
function onEachNotamActiveGeozone(feature, layer) {
  // Highlight geozone when popup is opened (when it is clicked)
  layer.on("popupopen", (e) => highlightFeature(e.target, false));
  // Remove highlight when popup is closed (when something else is clicked or the popup is closed)
  layer.on("popupclose", (e) => resetHighlight(notamActiveGeozoneLayer, e.target));

  // Only popup when it's allowed to show popups
  layer.on("popupopen", (e) => {
    if (cannotShowPopup()) {
      e.popup.close();
    }
  });

  // When geozone is clicked, replace popup content to include the height of the clicked location
  layer.on("click", (e) => {
    if (e.sourceTarget?.feature.properties && e.latlng && notamFutureControl) {
      const baseContent = popupContentNotams(e.sourceTarget.feature.properties);
      e.sourceTarget.setPopupContent(baseContent);

      surfaceHeightManager.setHeightTextOnPopup(e.latlng, e.sourceTarget.getPopup());
    }
  });

  // Set default popup content
  if (feature.properties && notamFutureControl) {
    var text = popupContentNotams(feature.properties);
    layer.bindPopup(text);
  }
}
/* pointToLayerNotamActiveGeozone(point, latlng) */

// Functions to render features for new Geozones created by NOTAMS
/* filterNotamNewGeozone(feature) */
/**
 * @param {Feature} feature
 */
function filterNotamNewGeozone(feature) {
  if (feature.properties && notamFutureControl) {
    const props = feature.properties;

    // Change dates so the hours won't impact filtering on date
    var startDate = (new Date(props.activityStart)).setUTCHours(1, 0, 0);
    var currentDate = notamFutureControl.getCurrentDate().setUTCHours(2, 0, 0);
    var endDate = (new Date(props.validityEnd)).setUTCHours(3, 0, 0);

    return (startDate <= currentDate && currentDate <= endDate);
  }

  return false;
}
/* styleNotamNewGeozone(feature) */
/* onEachNotamNewGeozone(feature, layer) */
function onEachNotamNewGeozone(feature, layer) {
  // Highlight marker when popup is opened (when it is clicked)
  layer.on("popupopen", (e) => highlightFeature(e.target, true));
  // Remove highlight when popup is closed (when something else is clicked or the popup is closed)
  layer.on("popupclose", (e) => resetHighlight(notamNewGeozoneLayer, e.target));

  // Only popup when it's allowed to show popups
  layer.on("popupopen", (e) => {
    if (cannotShowPopup()) {
      e.popup.close();
    }
  });

  // When geozone is clicked, replace popup content to include the height of the clicked location
  layer.on("click", (e) => {
    if (e.sourceTarget?.feature.properties && e.latlng) {
      const baseContent = popupContentSingleNotam(e.sourceTarget.feature.properties);
      e.sourceTarget.setPopupContent(baseContent);

      surfaceHeightManager.setHeightTextOnPopup(e.latlng, e.sourceTarget.getPopup());
    }
  });

  // Set default popup content
  if (feature.properties) {
    layer.bindPopup(popupContentSingleNotam(feature.properties));
  }
}
/* pointToLayerNotamNewGeozone(point, latlng) */
function pointToLayerNotamNewGeozone(point, latlng) {
  if (point.properties.radius) {
    return L.circle(latlng, { radius: point.properties.radius });
  } else {
    return L.circleMarker(latlng, styleNotamGeozone);
  }
}

// Functions to render Railway features
/* filterRailway(feature) */
/* styleRailway(feature) */
/* onEachRailway(feature, layer) */
/**
 * @param {Feature} feature
 * @param {L.Layer} layer
 */
function onEachRailway(feature, layer) {
  // Highlight railway when popup is opened (when it is clicked)
  layer.on("popupopen", (e) => highlightFeature(e.target, true));
  // Remove highlight when popup is closed (when something else is clicked or the popup is closed)
  layer.on("popupclose", (e) => resetHighlight(railwayLayer, e.target));

  // Only popup when it's allowed to show popups
  layer.on("popupopen", (e) => {
    if (cannotShowPopup()) {
      e.popup.close();
    }
  });

  if (feature.properties) {
    const props = feature.properties;
    layer.bindPopup(`Line: ${props.label}`);
  }
}
/* pointToLayerRailway(point, latlng) */

// Functions to render HighVoltageLine features
/* filterHighVoltageLine(feature) */
/* styleHighVoltageLine(feature) */
/* onEachHighVoltageLine(feature, layer) */
/* pointToLayerHighVoltageLine(point, latlng) */

// Functions to render CellTower features
/* filterCellTower(feature) */
/* styleCellTower(feature) */
/* onEachCellTower(feature, layer) */
/**
 * @param {Feature} feature
 * @param {L.Layer} layer
 */
function onEachCellTower(feature, layer) {
  // Highlight marker when popup is opened (when it is clicked)
  layer.on("popupopen", (e) => highlightFeature(e.target, true));
  // Remove highlight when popup is closed (when something else is clicked or the popup is closed)
  layer.on("popupclose", (e) => resetHighlight(cellTowerLayer, e.target));

  // Only popup when it's allowed to show popups
  layer.on("popupopen", (e) => {
    if (cannotShowPopup()) {
      e.popup.close();
    }
  });

  var text = "<b>Cell Tower</b>";

  if (feature.properties) {
    const props = feature.properties;

    text += "<br>Operators:";
    if (props["communication:gsm-r"] && props["operator"]) {
      text += `<br>&nbsp;\u2022 ${props.operator}`;
    }
    for (var key in props) {
      if (key.startsWith("ref:BE:") && key != "ref:BE:BIPT") {
        text += `<br>&nbsp;\u2022 ${key.slice(7)}`
      }
    }

    // Add height if it's in the properties
    if (props["height"]) {
      text += `<br>Height: ${props.height}m`;
    }
  }

  layer.bindPopup(text);
}
/* pointToLayerCellTower(point, latlng) */
/**
 * @param {Feature} point
 * @param {L.LatLng} latlng
 */
function pointToLayerCellTower(point, latlng) {
  return L.circleMarker(latlng);
}

// Functions to render WindTurbine features
/* filterWindTurbine(feature) */
/* styleWindTurbine(feature) */
/* onEachWindTurbine(feature, layer) */
/**
 * @param {Feature} feature
 * @param {L.Layer} layer
 */
function onEachWindTurbine(feature, layer) {
  // Highlight marker when popup is opened (when it is clicked)
  layer.on("popupopen", (e) => highlightFeature(e.target, true));
  // Remove highlight when popup is closed (when something else is clicked or the popup is closed)
  layer.on("popupclose", (e) => resetHighlight(windTurbineLayer, e.target));

  // Only popup when it's allowed to show popups
  layer.on("popupopen", (e) => {
    if (cannotShowPopup()) {
      e.popup.close();
    }
  });

  var text = "<b>Wind Turbine</b>";

  if (feature.properties) {
    const props = feature.properties;

    // Add height if it's in the properties
    if (props["height"]) {
      // The height is from ground to top of the blade
      text += `<br>Height: ${props.height}m`;
    } else if (props["rotor:diameter"]) {
      // Calculate height using the hub height and the radius of the blade
      var rotor_diameter = parseInt(props["rotor:diameter"]);
      if (props["height:hub"]) {
        var height_hub = parseInt(props["height:hub"])
        text += `<br>Height: ${rotor_diameter / 2 + height_hub}m`;
      } else {
        // Estimate the hub height as the radius of the blade
        text += `<br>Height: ${rotor_diameter}m (estimate)`;
      }
    }
  }

  layer.bindPopup(text);
}
/* pointToLayerWindTurbine(point, latlng) */
/**
 * @param {Feature} point
 * @param {L.LatLng} latlng
 */
function pointToLayerWindTurbine(point, latlng) {
  return L.circleMarker(latlng);
}

// Functions to render Obstacle features
/* filterObstacle(feature) */
/* styleObstacle(feature) */
/* onEachObstacle(feature, layer) */
/**
 * @param {Feature} feature
 * @param {L.Layer} layer
 */
function onEachObstacle(feature, layer) {
  // Highlight marker when popup is opened (when it is clicked)
  layer.on("popupopen", (e) => highlightFeature(e.target, true));
  // Remove highlight when popup is closed (when something else is clicked or the popup is closed)
  layer.on("popupclose", (e) => resetHighlight(obstacleLayer, e.target));

  // Only popup when it's allowed to show popups
  layer.on("popupopen", (e) => {
    if (cannotShowPopup()) {
      e.popup.close();
    }
  });

  var text = "<b>Obstacle</b>";

  if (feature.properties) {
    const props = feature.properties;

    // Decide type name
    if (props["man_made"]) {
      if (props["man_made"] == "tower") text = "<b>Tower</b>";
      if (props["man_made"] == "chimney") text = "<b>Chimney</b>";
      if (props["man_made"] == "crane") text = "<b>Crane</b>";
      if (props["man_made"] == "water_tower") text = "<b>Water tower</b>";
      if (props["man_made"] == "antenna") text = "<b>Antenna</b>";
    }
    if (props["communication:radio"]) text = "<b>Communication tower</b>";
    if (props["communication:television"]) text = "<b>Communication tower</b>";
    if (props["tower:type"]) {
      if (props["tower:type"] == "communication") text = "<b>Communication tower</b>";
      if (props["tower:type"] == "cooling") text = "<b>Cooling tower</b>";
      if (props["tower:type"] == "bell_tower") text = "<b>Bell tower</b>";
    }
    if (props["building"]) {
      if (props["building"] == "water_tower") text = "<b>Water tower</b>";
      if (props["building"] == "church") text = "<b>Church</b>";
      if (props["building"] == "cathedral") text = "<b>Cathedral</b>";
    }

    // Add height if it's in the properties
    if (props["height"]) {
      text += `<br>Height: ${props.height}m`;
    }
  }

  layer.bindPopup(text);
}
/* pointToLayerObstacle(point, latlng) */
/**
 * @param {Feature} point
 * @param {L.LatLng} latlng
 */
function pointToLayerObstacle(point, latlng) {
  return L.circleMarker(latlng);
}

// Functions to render Population density features
/* filterPopulationDensity(feature) */
function getColor(density) {
  if (density > 5000) return "#54278f";
  if (density > 2000) return "#756bb1";
  if (density > 1000) return "#9e9ac8";
  if (density > 250) return "#cbc9e2";
  if (density > 1) return "#f2f0f7";
  return "#ffffff";
}
/**
 * @param {Feature} feature
 */
function stylePopulationDensity(feature) {
  if (feature.properties) {
    return Object.assign({}, stylePopulationDensityBase, {
      fill: (feature.properties.pop_dens > 1),
      fillColor: getColor(feature.properties.pop_dens),
    });
  }
}
/**
 * @param {Object} properties properties of the Feature
 */
function popupContentPopulationDensity(properties) {
  if (properties) {
    var text = "";
    text += `Population: ${properties.ms_pop}`;
    text += `<br>Population density: ${Math.round(properties.pop_dens)}`;
    return text;
  } else {
    return "";
  }
}
/**
 * @param {Feature} feature
 * @param {L.Layer} layer
 */
function onEachPopulationDensity(feature, layer) {
  // Highlight population density square when popup is opened (when it is clicked)
  layer.on("popupopen", (e) => highlightFeature(e.target, false));
  // Remove highlight when popup is closed (when something else is clicked or the popup is closed)
  layer.on("popupclose", (e) => resetHighlight(populationDensityLayer, e.target));

  // Only popup when it's allowed to show popups
  layer.on("popupopen", (e) => {
    if (cannotShowPopup()) {
      e.popup.close();
    }
  });

  // When population density square is clicked, replace popup content to include the height of the clicked location
  layer.on("click", (e) => {
    if (e.sourceTarget?.feature.properties && e.latlng) {
      const baseContent = popupContentPopulationDensity(e.sourceTarget.feature.properties);
      e.sourceTarget.setPopupContent(baseContent);

      surfaceHeightManager.setHeightTextOnPopup(e.latlng, e.sourceTarget.getPopup());
    }
  });

  // Set default popup content
  if (feature.properties) {
    layer.bindPopup(popupContentPopulationDensity(feature.properties));
  }
}
/* pointToLayerPopulationDensity(point, latlng) */


/**
 * Highlight the given layer. Option to do layer.bringToFront().
 * This would break the ordering of small polygons on top of large polygons, so give the option to do this.
 * 
 * @param {L.GeoJSON} layer The layer to highlight
 * @param {Boolean} bringToFront Wether to bring the layer to the front
 */
function highlightFeature(layer, bringToFront) {
  layer.setStyle(styleHighlight);

  if (bringToFront) {
    layer.bringToFront();
  }
}

/**
 * Stop highlighting a layer that is part of a GeoJSON layer.
 * With Canvas renderer, resetStyle() does not work, so when resetStyle option is given, apply that style instead to stop the highlighting.
 * 
 * @param {L.GeoJSON} geojson The GeoJSON layer that contains the layer to stop highlighting
 * @param {L.GeoJSON} layer The layer to stop highlighting
 * @param {L.PathOptions | L.StyleFunction<any>} resetStyle Optional, reset style (original style) to use
 */
function resetHighlight(geojson, layer, resetStyle) {
  geojson.resetStyle(layer);

  if (resetStyle) {
    layer.setStyle(resetStyle);
  }
}

/*
 ***********************************
 *               MAP               *
 ***********************************
 */

const MIN_ZOOM = 9; // 3 or 9
const MAX_ZOOM = 19;

// Define base tile layers
const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  minZoom: MIN_ZOOM,
  maxZoom: MAX_ZOOM,
  attribution: '&copy; <a href="http://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>'
});
const osmHOT = L.tileLayer("https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png", {
  minZoom: MIN_ZOOM,
  maxZoom: MAX_ZOOM,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors, Tiles style by <a href="https://www.hotosm.org" target="_blank">Humanitarian OpenStreetMap Team</a> hosted by <a href="https://openstreetmap.fr" target="_blank">OpenStreetMap France</a>'
});
const openTopoMap = L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
  minZoom: MIN_ZOOM,
  maxZoom: MAX_ZOOM,
  attribution: 'Map data: &copy; <a href="http://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors, <a href="http://viewfinderpanoramas.org" target="_blank">SRTM</a> | Map style: &copy; <a href="https://opentopomap.org" target="_blank">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0" target="_blank">CC-BY-SA</a>)'
});

// Define overlay layers
const flightZoneLayer = L.featureGroup();
const contingencyZoneLayer = L.featureGroup();
const bufferZoneLayer = L.featureGroup();

const geozoneLayer = L.geoJSON([], {
  filter: filterGeozone,
  style: styleGeozone,
  onEachFeature: onEachGeozone,
});
const notamActiveGeozoneLayer = L.geoJSON([], {
  filter: filterNotamActiveGeozone,
  style: styleNotamGeozone,
  onEachFeature: onEachNotamActiveGeozone,
});
const notamNewGeozoneLayer = L.geoJSON([], {
  filter: filterNotamNewGeozone,
  style: styleNotamGeozone,
  onEachFeature: onEachNotamNewGeozone,
  pointToLayer: pointToLayerNotamNewGeozone,
});
const railwayLayer = L.geoJSON([], {
  style: styleRailway,
  onEachFeature: onEachRailway,
});
const highVoltageLineLayer = L.geoJSON([], {
  style: styleHighVoltageLine,
});
const cellTowerLayer = L.geoJSON([], {
  style: styleCellTower,
  onEachFeature: onEachCellTower,
  pointToLayer: pointToLayerCellTower,
});
const windTurbineLayer = L.geoJSON([], {
  style: styleWindTurbine,
  onEachFeature: onEachWindTurbine,
  pointToLayer: pointToLayerWindTurbine,
});
const obstacleLayer = L.geoJSON([], {
  style: styleObstacle,
  onEachFeature: onEachObstacle,
  pointToLayer: pointToLayerObstacle,
});
const populationDensityLayer = L.geoJSON([], {
  style: stylePopulationDensity,
  onEachFeature: onEachPopulationDensity,
});


// Initialize the map + set visible layers
const layers = [
  osm,
  flightZoneLayer,
  contingencyZoneLayer,
  bufferZoneLayer,
  railwayLayer,
];
const map = L.map("map", {
  layers: layers,
  maxBounds: [[51.6, 6.5], [49.5, 2.2]],
  editable: true,
  editOptions: {
    featuresLayer: flightZoneLayer,
    polylineClass: L.PolylineLinked,
    polygonClass: L.PolygonLinked,
    rectangleClass: L.RectangleLinked,
    circleClass: L.CircleLinked,
  },
});

// Request location of device and set view to location
map.locate({ setView: true, maxZoom: MAX_ZOOM });
map.on("locationfound", (e) => { console.log("Found location:", e.latlng); });
map.on("locationerror", (e) => { console.log(e.message); map.setView([50.848, 4.357], 11); });

// Add map controls and register map events AFTER the map is loaded
map.on("load", (event) => {
  console.log("Map loaded");
  
  console.log("Registering map controls and events");
  addEditControl();
  addBuffersVisibilityControl();
  registerEditableToggleEditEvents();
  registerEditableVertexCtrlClickEvent();
  registerMapKeydownEvent();
  registerEditableTooltipEvents();
  addDrawingInfoControl();
  addSettingsSidebarControl();
  addScaleControl();
  addPolylineMeasureControl();
  addPolylineMeasurePopulationDensityHack();
  addSurfaceHeightManager();
  registerEditableSuppressEventForwarder();
  //addNotamFutureControl(); // FIXME: api moved, no longer accessible
  console.log("Map controls and events registered")
});


// Create layer controls
const baseMaps = {
  "OpenStreetMap": osm,
  "OSM Humanitarian": osmHOT,
  "OpenTopoMap": openTopoMap,
};
const overlayMaps = {
  // "No-Fly Zones": geozoneLayer, // FIXME: api moved, no longer accessible
  // "NOTAMS": notamActiveGeozoneLayer, // FIXME: api moved, no longer accessible
  "Railways": railwayLayer,
  "High-Voltage Lines": highVoltageLineLayer,
  "Cell Towers": cellTowerLayer,
  "Wind Turbines": windTurbineLayer,
  "Obstacles": obstacleLayer,
  "Population density": populationDensityLayer,
};
const layerControl = L.control.layers(baseMaps, overlayMaps).addTo(map);

// Give checkboxes in the overlay menu a custom color
function styleOverlayCheckboxes() {
  document.getElementsByClassName("leaflet-control-layers-overlays")[0].childNodes.forEach(child => {
    switch (child.childNodes[0].childNodes[1].textContent.trim()) {
      case "No-Fly Zones":
        child.childNodes[0].childNodes[0].setAttribute("style", "accent-color: #ed5151;");
        break;
      case "NOTAMS":
        child.childNodes[0].childNodes[0].setAttribute("style", "accent-color: #1db9de;");
        break;
      case "Railways":
        child.childNodes[0].childNodes[0].setAttribute("style", "accent-color: #ff0000;");
        break;
      case "High-Voltage Lines":
        child.childNodes[0].childNodes[0].setAttribute("style", "accent-color: #0000ff;");
        break;
      case "Cell Towers":
        child.childNodes[0].childNodes[0].setAttribute("style", "accent-color: #ff7800;");
        break;
      case "Wind Turbines":
        child.childNodes[0].childNodes[0].setAttribute("style", "accent-color: #cccccc;");
        break;
      case "Obstacles":
        child.childNodes[0].childNodes[0].setAttribute("style", "accent-color: #555555;");
        break;
      case "Population density":
        child.childNodes[0].childNodes[0].setAttribute("style", "accent-color: #756bb1;");
        break;
      default:
        break;
    }
  });
}


// Make sure layers are ordered correctly
flightZoneLayer.on("layeradd", () => {
  flightZoneLayer.bringToFront();
});
contingencyZoneLayer.on("layeradd", () => {
  contingencyZoneLayer.bringToFront();
  flightZoneLayer.bringToFront();
});
bufferZoneLayer.on("layeradd", () => {
  bufferZoneLayer.bringToFront();
  contingencyZoneLayer.bringToFront();
  flightZoneLayer.bringToFront();
});

bufferZoneLayer.bringToFront();
contingencyZoneLayer.bringToFront();
flightZoneLayer.bringToFront();


/*
 ***********************************
 *             DRAWING             *
 ***********************************
 */

/*
 * This is no longer working after merging "drone-map" and "buffers"
 * `map.editTools` is undefined at this point, but if we wait like 1 sec it's fine
 */

// Drawing controls
L.Control.EditControl = L.Control.extend({
  options: {
    position: "topleft",
  },

  onAdd: function (_map) {
    var container = L.DomUtil.create("div", "leaflet-bar");
    L.DomEvent.disableClickPropagation(container); // Prevent drawing when clicking on control

    /*
      * Line Control
      */
    var lineControl = L.DomUtil.create("a", "", container);

    lineControl.title = "Create a new line";
    lineControl.innerHTML = '<img src="img/polyline.svg" alt="Line">';

    L.DomEvent.on(lineControl, "click", function (event) {
      L.DomEvent.stop(event);
      _map.editTools.startPolyline.call(_map.editTools);
    });

    /*
      * Polygon Control
      */
    var polygonControl = L.DomUtil.create("a", "", container);

    polygonControl.title = "Create a new polygon";
    polygonControl.innerHTML = '<img src="img/polygon.svg" alt="Polygon">';

    L.DomEvent.on(polygonControl, "click", function (event) {
      L.DomEvent.stop(event);
      _map.editTools.startPolygon.call(_map.editTools);
    });

    /*
      * Circle Control
      */
    var circleControl = L.DomUtil.create("a", "", container);

    circleControl.title = "Create a new circle";
    circleControl.innerHTML = '<img src="img/circle.svg" alt="Circle">';

    L.DomEvent.on(circleControl, "click", function (event) {
      L.DomEvent.stop(event);
      _map.editTools.startCircle.call(_map.editTools);
    });

    return container;
  },
});

function addEditControl() { // To be done on map load
  map.addControl(new L.Control.EditControl());

  // Toggle "drawingMode" flag to disable popups during drawing
  map.on("editable:drawing:start", () => _drawingMode = true);
  map.on("editable:drawing:end", () => _drawingMode = false);
}


// Buffer layer visibility control
L.Control.BuffersVisibilityControl = L.Control.extend({
  options: {
    position: "topleft",
  },

  visible: true,

  initialize: function (options) {
    L.setOptions(this, options);

    this.flightLayer = (options && options.flightLayer) ? options.flightLayer : flightZoneLayer;
    this.contingencyLayer = (options && options.contingencyLayer) ? options.contingencyLayer : contingencyZoneLayer;
    this.bufferLayer = (options && options.bufferLayer) ? options.bufferLayer : bufferZoneLayer;
  },

  onAdd: function (_map) {
    var container = L.DomUtil.create("div", "control-buffers-visibility leaflet-bar");
    L.DomEvent.disableClickPropagation(container);

    this.link = L.DomUtil.create("a", "", container);
    this.link.title = "Hide buffer layers";

    this.img = L.DomUtil.create("img", "", this.link);
    this.img.src = "img/eye.svg";
    this.img.alt = "Hide";

    L.DomEvent.on(this.link, "click", function (event) {
      L.DomEvent.stop(event);

      if (this.visible) {
        // Hide buffer layers
        this.contingencyLayer.removeFrom(_map);
        this.bufferLayer.removeFrom(_map);

        this.link.title = "Show buffer layers";
        this.img.src = "img/eye-slash.svg";
        this.img.alt = "Show";
      } else {
        // Show buffer layers
        this.contingencyLayer.addTo(_map);
        this.bufferLayer.addTo(_map);

        this.bufferLayer.bringToFront();
        this.contingencyLayer.bringToFront();
        this.flightLayer.bringToFront();

        this.link.title = "Hide buffer layers";
        this.img.src = "img/eye.svg";
        this.img.alt = "Hide";
      }
      this.visible = !this.visible;
    }, this);

    return container;
  },
});

function addBuffersVisibilityControl() { // To be done on map load
  map.addControl(new L.Control.BuffersVisibilityControl({
    flightLayer: flightZoneLayer,
    contingencyLayer: contingencyZoneLayer,
    bufferLayer: bufferZoneLayer,
  }));
}


// Manipulating drawn shapes
function registerEditableToggleEditEvents() { // To be done on map load
  // editable:enable and editable:disable fired by toggleEdit(), enableEdit(), disableEdit()
  map.editTools.on("editable:enable", function (event) {
    if (this.currentPolygon) {
      this.currentPolygon.disableEdit();
    }
    this.currentPolygon = event.layer;
    // Only do Polygon-specific drawing stuff when starting to draw a Polygon
    if (this.currentPolygon instanceof L.Polygon) {
      this.fire("editable:enabled");
    }
  });

  map.editTools.on("editable:disable", function (event) {
    delete this.currentPolygon;
  });
}


// Double-click shape (or buffers) toggles editing of shape
function onToggleEdit(event) {
  if (event.layer instanceof L.Path) {
    event.layer.on("dblclick", L.DomEvent.stop).on("dblclick", event.layer.toggleEdit);

    if (event.layer.contingency) {
      event.layer.contingency.on("dblclick", L.DomEvent.stop).on("dblclick", function (ev) {
        ev.target.parent.toggleEdit();
      });
    }

    if (event.layer.buffer) {
      event.layer.buffer.on("dblclick", L.DomEvent.stop).on("dblclick", function (ev) {
        ev.target.parent.toggleEdit();
      });
    }
  }
}

function offToggleEdit(event) {
  if (event.layer instanceof L.Path) {
    event.layer.off("dblclick", L.DomEvent.stop).off("dblclick", event.layer.toggleEdit);
  }

  if (event.layer.contingency) {
    event.layer.contingency.off("dblclick", L.DomEvent.stop).off("dblclick", function (ev) {
      ev.target.parent.toggleEdit();
    });
  }

  if (event.layer.buffer) {
    event.layer.buffer.off("dblclick", L.DomEvent.stop).off("dblclick", function (ev) {
      ev.target.parent.toggleEdit();
    });
  }
}

flightZoneLayer.on("layeradd", onToggleEdit);
flightZoneLayer.on("layerremove", offToggleEdit);


// Ctrl + click polygon enables drawing hole in polygon
function drawNewHole(event) {
  if ((event.originalEvent.ctrlKey || event.originalEvent.metaKey) && event.target.editEnabled()) {
    event.target.editor.newHole(event.latlng);
  }
}

function onDrawNewHole(event) {
  if (event.layer instanceof L.Polygon) {
    event.layer.on("click", L.DomEvent.stop).on("click", drawNewHole);
  }
}

function offDrawNewHole(event) {
  if (event.layer instanceof L.Polygon) {
    event.layer.off("click", L.DomEvent.stop).off("click", drawNewHole);
  }
}

flightZoneLayer.on("layeradd", onDrawNewHole);
flightZoneLayer.on("layerremove", offDrawNewHole);


// Ctrl + click on end of line continues drawing the line
function registerEditableVertexCtrlClickEvent() { // To be done on map load
  map.on("editable:vertex:ctrlclick editable:vertex:metakeyclick", (event) => event.vertex.continue());
}


// Shift + click shape (or buffers) to delete shape, while editing shape
function deleteShape(event) {
  if (event.originalEvent.shiftKey && event.target.editEnabled()) {
    event.target.removeFrom(flightZoneLayer);
    stopDrawing();
  }
}

function onDeleteShape(event) {
  if (event.layer instanceof L.Path) {
    event.layer.on("click", L.DomEvent.stop).on("click", deleteShape);

    if (event.layer.contingency) {
      event.layer.contingency.on("click", L.DomEvent.stop).on("click", function (ev) {
        ev.target = ev.target.parent;
        deleteShape(ev);
      });
    }

    if (event.layer.buffer) {
      event.layer.buffer.on("click", L.DomEvent.stop).on("click", function (ev) {
        ev.target = ev.target.parent;
        deleteShape(ev);
      });
    }
  }
}

function offDeleteShape(event) {
  if (event.layer instanceof L.Path) {
    event.layer.off("click", L.DomEvent.stop).off("click", deleteShape);
  }

  if (event.layer.contingency) {
    event.layer.contingency.off("click", L.DomEvent.stop).off("click", function (ev) {
      ev.target = ev.target.parent;
      deleteShape(ev);
    });
  }

  if (event.layer.buffer) {
    event.layer.buffer.off("click", L.DomEvent.stop).off("click", function (ev) {
      ev.target = ev.target.parent;
      deleteShape(ev);
    });
  }
}

flightZoneLayer.on("layeradd", onDeleteShape);
flightZoneLayer.on("layerremove", offDeleteShape);


// Esc to cancel drawing
function stopDrawing() {
  map.editTools.stopDrawing();
  map.fire("editable:drawing:end");
}

function registerMapKeydownEvent() { // To be done on map load
  map.on("keydown", function (event) {
    if (event.originalEvent.key == "Escape" && map.editTools.currentPolygon) {
      stopDrawing();
    }
  });
}


// Tooltip while drawing
const tooltip = L.DomUtil.get("tooltip");
function addTooltip() {
  L.DomEvent.on(document, "mousemove", moveTooltip);
  if (map.editTools.currentPolygon instanceof L.Polygon) {
    // Polygon
    tooltip.innerHTML = "Click on the map to start a polygon.";
  } else if (map.editTools.currentPolygon instanceof L.Circle) {
    // Circle
    tooltip.innerHTML = "Click (hold) and drag on the map to draw a circle.";
  } else {
    // Line - default
    tooltip.innerHTML = "Click on the map to start a line.";
  }
  tooltip.style.display = "block";
}

function removeTooltip() {
  tooltip.innerHTML = "";
  tooltip.style.display = "none";
  L.DomEvent.off(document, "mousemove", moveTooltip);
}

function moveTooltip(event) {
  tooltip.style.left = event.clientX + 20 + "px";
  tooltip.style.top = event.clientY - 10 + "px";
}

function updateTooltip(event) {
  if (map.editTools.currentPolygon instanceof L.Polygon) {
    // Polygon
    if (event.layer.editor._drawnLatLngs.length < event.layer.editor.MIN_VERTEX - 1) {
      tooltip.innerHTML = "Click on the map to continue polygon.";
    } else {
      tooltip.innerHTML = "Click on first/last point to finish polygon.";
    }
  } else if (map.editTools.currentPolygon instanceof L.Circle) {
    // Circle
  } else {
    // Line - default
    if (event.layer.editor._drawnLatLngs.length < event.layer.editor.MIN_VERTEX - 1) {
      tooltip.innerHTML = "Click on the map to continue line.";
    } else {
      tooltip.innerHTML = "Click on last point to finish line.";
    }
  }
}

function registerEditableTooltipEvents() { // To be done on map load
  map.on("editable:drawing:start", addTooltip);
  map.on("editable:drawing:end", removeTooltip);
  map.on("editable:drawing:click", updateTooltip);
}


// Drawing info box
L.Control.DrawingInfoControl = L.Control.extend({
  options: {
    position: "bottomright",
  },

  onAdd: function (_map) {
    var container = L.DomUtil.create("div", "control-drawing-info info");
    L.DomEvent.disableClickPropagation(container);

    this.infoContentShow = "<b>Drawing information:</b>";
    this.infoContentShow += "<br>&nbsp;\u2022 Click one of the icons to start drawing.";
    this.infoContentShow += "<br>&nbsp;\u2022 Press <kbd>esc</kbd> to cancel drawing.";
    this.infoContentShow += "<br>&nbsp;\u2022 Double click on shape to toggle editing.";

    this.infoContentShow += "<br><b>While editing:</b>";
    this.infoContentShow += "<br>&nbsp;\u2022 Drag shape to move it.";
    this.infoContentShow += "<br>&nbsp;\u2022 Drag point to change the shape.";
    this.infoContentShow += "<br>&nbsp;\u2022 Click point to remove point from shape.";
    this.infoContentShow += "<br>&nbsp;\u2022 Click middle point to insert point in line of shape.";
    this.infoContentShow += "<br>&nbsp;\u2022 <kbd>Ctrl</kbd>+click polygon to create hole in polygon.";
    this.infoContentShow += "<br>&nbsp;\u2022 <kbd>Ctrl</kbd>+click on end of line to continue drawing.";
    this.infoContentShow += "<br>&nbsp;\u2022 <kbd>Shift</kbd>+click on shape to delete it.";

    this.infoContentHidden = "<center><b>Draw<br>Info</b></center>";

    this.info = L.DomUtil.create("span", "", container);
    this.info.title = "Show Draw Info";
    this.info.innerHTML = this.infoContentHidden;

    this.show = false;
    L.DomEvent.on(container, "click", function (event) {
      L.DomEvent.stop(event);

      this.show = !this.show;
      if (this.show) {
        this.info.title = "Hide Draw Info";
        this.info.innerHTML = this.infoContentShow;
      } else {
        this.info.title = "Show Draw Info";
        this.info.innerHTML = this.infoContentHidden;
      }
    }, this);

    return container;
  },
});

function addDrawingInfoControl() { // To be done on map load
  map.addControl(new L.Control.DrawingInfoControl());
}


// TODO Add delete all shapes/clear map button

// TODO Add undo/redo functionality 


/*
 ***********************************
 *             OFFSET              *
 ***********************************
 */

// https://github.com/junmer/clipper-lib
// https://sourceforge.net/p/jsclipper/wiki/Home%206/
// https://stackoverflow.com/questions/13248896/offsetting-polygons-in-javascript

function latlngs2paths(latlngs) {
  var paths = [];
  if (latlngs instanceof Array) {
    latlngs.forEach(latlng => paths.push(latlngs2paths(latlng)));
  } else {
    var point = map.latLngToContainerPoint(latlngs);
    paths = { X: point.x, Y: point.y };
  }
  return paths;
}

function paths2latlngs(paths) {
  var latlngs = [];
  if (paths instanceof Array) {
    paths.forEach(path => latlngs.push(paths2latlngs(path)));
  } else {
    var latlng = map.containerPointToLatLng({ x: paths.X, y: paths.Y });
    latlngs = { lat: latlng.lat, lng: latlng.lng };
  }
  return latlngs;
}

/**
 * Given a distance in meters, returns the offset used for ClipperOffset delta.
 * 
 * @param {Number} distance_m distance in meters
 * @returns distance in pixels to be used for ClipperOffset delta
 */
function distanceToOffset(distance_m) {
  // https://stackoverflow.com/questions/27545098/leaflet-calculating-meters-per-pixel-at-zoom-level/31266377
  // https://wiki.openstreetmap.org/wiki/Zoom_levels

  function metersPerPixel() {
    // https://stackoverflow.com/questions/27545098/leaflet-calculating-meters-per-pixel-at-zoom-level/31266377#31266377
    const EarthCircumference_m = 40075016.686;
    return EarthCircumference_m * Math.abs(Math.cos(map.getCenter().lat * Math.PI / 180)) / Math.pow(2, map.getZoom() + 8);
  }

  return distance_m / metersPerPixel();
}

/**
 * Checks if an array is an array of coordinates. Coordinates should be on the first level of the array.
 * A coordinate can be a `L.LatLng` object and must have `lat` and `lng` and optional `alt`.
 * A coordinate can be a `Point` object and must have `x`/`X` and `y`/`Y`.
 * A coordinate can be a `Number[]` with `Number` 2-3 items, in format [lng, lat, alt?].
 * 
 * @param {Array} array
 * @returns {Boolean}
 */
function isCoordsArray(array) {
  if (array instanceof Array && array.length > 0) {
    if (array[0] instanceof Array) { // [lng, lat, alt?]
      return (array[0].length >= 2 && typeof array[0][0] === "number" && typeof array[0][1] === "number");
    } else if (array[0] instanceof Object) { // LatLng or Point
      return ((!!array[0].lat && !!array[0].lng) || ((!!array[0].x || !!array[0].X) && (!!array[0].y || !!array[0].Y)));
    }
  }
  return false;
}

/**
 * Offset a shape to create a buffer, by inflating or deflating the shape.
 * 
 * @param {L.Polyline | L.Polygon | L.Rectangle | L.Circle} layerShape to be offset
 * @param {Number} offset_m Offset in meters
 * @returns {L.Polygon | L.Circle | null} Offset shape
 */
function createBuffer(layer, offset_m) {
  if (!layer || !(layer instanceof L.Polyline || layer instanceof L.Circle)) {
    console.warn("Provided shape is not a rectangle, polygon, polyline or circle");
    return null;
  }

  var buffer = null;
  if (layer instanceof L.Polyline) { // Polyline, Polygon, Rectangle
    buffer = createBufferPoly(layer, offset_m);
  } else if (layer instanceof L.Circle) { // Circle
    buffer = createBufferCircle(layer, offset_m);
  }

  // Add additional properties
  if (buffer && buffer.options) {
    buffer.options.offset = offset_m;
  }

  return buffer;
}

/**
 * Offset a poly shape to create a buffer, by inflating or deflating the shape.
 * 
 * @see https://sourceforge.net/p/jsclipper/wiki/Home%206/
 * @param {L.Polyline | L.Polygon | L.Rectangle} layer Poly shape to be offset
 * @param {Number} offset_m Offset in meters
 * @returns {L.Polygon | null} Offset poly shape
 */
function createBufferPoly(layer, offset_m) {
  if (!layer || !(layer instanceof L.Polyline)) {
    console.warn("Provided shape is not a rectangle, polygon or polyline");
    return null;
  }

  if (typeof offset_m !== "number" || offset_m <= 0) {
    console.warn("Invalid buffer offset, defaulting to 0.001");
    offset_m = 0.001;
  }

  // B1. Include library

  // B2. Create path
  var paths = latlngs2paths(layer.getLatLngs());

  // B3. Scale up polygon coordinates
  //  Because Clipper library uses "integer" coordinates, we have to scale up coordinates to maintain precision
  const scale = 100;
  if (paths[0] instanceof Array) { // MultiShape
    ClipperLib.JS.ScaleUpPaths(paths, scale);
  } else { // Single shape
    ClipperLib.JS.ScaleUpPath(paths, scale);
  }

  // B4.1 Simplifying
  //  Remove self-intersections from polygons
  //  ClipperLib.PolyFillType = { pftEvenOdd: 0, pftNonZero: 1, pftPositive: 2, pftNegative: 3 };
  if (layer instanceof L.Polygon) { // Polygon, Rectangle
    if (paths[0] instanceof Array) { // MultiShape
      paths = ClipperLib.Clipper.SimplifyPolygons(paths, ClipperLib.PolyFillType.pftEvenOdd);
    } else { // Single shape
      paths = ClipperLib.Clipper.SimplifyPolygon(paths, ClipperLib.PolyFillType.pftEvenOdd);
    }
  } else { // Polyline
    // Don't simplify lines
  }

  // B4.2 Cleaning
  //  Prevent distortions after ofsetting caused by too-near points
  const cleanDelta = 0.1;
  paths = ClipperLib.JS.Clean(paths, cleanDelta * scale);

  // B5. Create an instance of ClipperOffset object
  //  Used for inflating/deflating
  const miterLimit = 2;
  const arcTolerance = 0.25;
  var co = new ClipperLib.ClipperOffset(miterLimit, arcTolerance);

  // Determine joinType and endType base on the type of shape
  //  ClipperLib.JoinType = { jtSquare: 0, jtRound: 1, jtMiter: 2 };
  //  ClipperLib.EndType = { etOpenSquare: 0, etOpenRound: 1, etOpenButt: 2, etClosedPolygon: 3, etClosedLine: 4 };
  var joinType, endType;
  if (layer instanceof L.Polygon) { // Polygon, Rectangle
    joinType = ClipperLib.JoinType.jtSquare;
    endType = ClipperLib.EndType.etClosedPolygon;
  } else { // Polyline
    joinType = ClipperLib.JoinType.jtSquare;
    endType = ClipperLib.EndType.etOpenSquare;
  }

  // B6. Add paths
  if (paths[0] instanceof Array) { // MultiShape
    co.AddPaths(paths, joinType, endType);
  } else { // Single shape
    co.AddPath(paths, joinType, endType);
  }

  // Convert offset in meters to offset in pixels
  var offset_px = distanceToOffset(offset_m);

  // B7. Create an empty solution and execute the offset operation
  //  Inflate with positive offset, deflate with negative offset
  var offsetted_paths = new ClipperLib.Paths();
  co.Execute(offsetted_paths, offset_px * scale);

  // Before drawing, the coordinates have to be scaled down by the scale factor
  ClipperLib.JS.ScaleDownPaths(paths, scale);
  ClipperLib.JS.ScaleDownPaths(offsetted_paths, scale);

  // B8. Drawing offsetted polygons
  var latlngs = paths2latlngs(offsetted_paths);
  if (layer instanceof L.Polygon) { // Polygon, Rectangle
    return L.polygon(latlngs);
  } else { // Polyline
    return L.polygon([latlngs]);
  }
}

/**
 * Offset a circle to create a buffer, by increasing or decreasing the circle radius.
 * 
 * @see https://sourceforge.net/p/jsclipper/wiki/Home%206/
 * @param {L.Circle} layer Circle to be offset
 * @param {Number} offset_m Offset in meters
 * @returns {L.Circle | null} Offset circle
 */
function createBufferCircle(layer, offset_m) {
  if (!layer || !(layer instanceof L.Circle)) {
    console.warn("Provided shape is not a circle");
    return null;
  }

  if (typeof offset_m !== "number" || offset_m <= 0) {
    console.warn("Invalid buffer offset, defaulting to 0.001");
    offset_m = 0.001;
  }

  var center = layer.getLatLng();
  var radius = layer.getRadius();

  return L.circle({ lat: center.lat, lng: center.lng }, { radius: radius + offset_m });
}


/*
 ***********************************
 *          EXPORT TO KML          *
 ***********************************
 */

/**
 * Add style options to the properties of a GeoJson Feature, according to the simplestyle-spec.
 * 
 * @see https://github.com/mapbox/simplestyle-spec
 * @param {Object} style Style options
 * @param {Object} properties Properties from GeoJson Feature
 */
function addSimpleStyleProperties(style, properties) {
  /*
   * https://github.com/mapbox/simplestyle-spec
   * 
   * OPTIONAL: default ""
   * A title to show when this item is clicked or
   * hovered over
   *  "title": "A title",
   * 
   * OPTIONAL: default ""
   * A description to show when this item is clicked or
   * hovered over
   *  "description": "A description",
   * 
   * OPTIONAL: default "medium"
   * specify the size of the marker. sizes
   * can be different pixel sizes in different
   * implementations
   * Value must be one of
   * "small"
   * "medium"
   * "large"
   *  "marker-size": "medium",
   * 
   * OPTIONAL: default ""
   * a symbol to position in the center of this icon
   * if not provided or "", no symbol is overlaid
   * and only the marker is shown
   * Allowed values include
   * - Icon ID
   * - An integer 0 through 9
   * - A lowercase character "a" through "z"
   *  "marker-symbol": "bus",
   * 
   * OPTIONAL: default "7e7e7e"
   * the marker's color
   * 
   * value must follow COLOR RULES
   *  "marker-color": "#fff",
   * 
   * OPTIONAL: default "555555"
   * the color of a line as part of a polygon, polyline, or
   * multigeometry
   * 
   * value must follow COLOR RULES
   *  "stroke": "#555555",
   * 
   * OPTIONAL: default 1.0
   * the opacity of the line component of a polygon, polyline, or
   * multigeometry
   * 
   * value must be a floating point number greater than or equal to
   * zero and less or equal to than one
   *  "stroke-opacity": 1.0,
   * 
   * OPTIONAL: default 2
   * the width of the line component of a polygon, polyline, or
   * multigeometry
   * 
   * value must be a floating point number greater than or equal to 0
   *  "stroke-width": 2,
   * 
   * OPTIONAL: default "555555"
   * the color of the interior of a polygon
   * 
   * value must follow COLOR RULES
   *  "fill": "#555555",
   * 
   * OPTIONAL: default 0.6
   * the opacity of the interior of a polygon. Implementations
   * may choose to set this to 0 for line features.
   * 
   * value must be a floating point number greater than or equal to
   * zero and less or equal to than one
   *  "fill-opacity" 0.5
   */


  /*
   * https://leafletjs.com/reference.html#path
   * stroke       Boolean true      Whether to draw stroke along the path. Set it to false to disable borders on polygons or circles.
   * color        String  '#3388ff' Stroke color
   * weight       Number  3         Stroke width in pixels
   * opacity      Number  1.0       Stroke opacity
   * lineCap      String  'round'   A string that defines shape to be used at the end of the stroke.
   * lineJoin     String  'round'   A string that defines shape to be used at the corners of the stroke.
   * dashArray    String  null      A string that defines the stroke dash pattern. Doesn't work on Canvas-powered layers in some old browsers.
   * dashOffset   String  null      A string that defines the distance into the dash pattern to start the dash. Doesn't work on Canvas-powered layers in some old browsers.
   * fill         Boolean depends   Whether to fill the path with color. Set it to false to disable filling on polygons or circles.
   * fillColor    String  *         Fill color. Defaults to the value of the color option
   * fillOpacity  Number  0.2       Fill opacity.
   * fillRule     String  'evenodd' A string that defines how the inside of a shape is determined.
   */

  if (style && properties) {
    var stroke = Object.keys(style).includes("stroke") ? style["stroke"] : false;
    var fill = Object.keys(style).includes("fill") ? style["fill"] : false;

    Object.keys(style).forEach(key => {
      switch (key) {
        case "color":
          if (stroke) properties["stroke"] = style["color"];
          break;
        case "weight":
          if (stroke) properties["stroke-width"] = style["weight"];
          break;
        case "opacity":
          if (stroke) properties["stroke-opacity"] = style["opacity"];
        case "fillColor":
          if (fill) properties["fill"] = style["fillColor"];
          break;
        case "fillOpacity":
          if (fill) properties["fill-opacity"] = style["fillOpacity"];
          break;
        case "stroke":
        case "lineCap":
        case "lineJoin":
        case "dashArray":
        case "dashOffset":
        case "fill":
        case "fillRule":
        default:
          break;
      }
    });
  }
}

/**
 * Converts a Leaflet layer to GeoJson Feature and add style according to the simplestyle-spec.
 * 
 * @param {L.Marker | L.Polyline | L.CircleMarker} layer
 * @returns {Feature | null}
 */
function getGeoJson(layer) {
  if (layer) {
    var geojson = layer.toGeoJSON();
    addSimpleStyleProperties(layer.options, geojson.properties);

    // Add additional properties that will be added to ExtendedData
    if (layer instanceof L.Circle) {
      var center = layer.getLatLng();
      // Format: lng,lat,alt
      geojson.properties.center = `${center.lng},${center.lat},${center.alt ? center.alt : 0}`;

      geojson.properties.radius = layer.getRadius();
    }
    if (layer.options.offset) {
      geojson.properties.offset = layer.options.offset;
    }
    return geojson;
  }
  return null;
}

/**
 * Adds altitude to all coordinates in a list of coordinates.
 * The list of coordinates will be modified in place.
 * 
 * @param {Array} coordinates List of coordinates, will be modified in place
 * @param {Number} altitude Altitude to add to ALL coordinates
 */
function addAltitudeToCoordinates(coordinates, altitude) {
  if (altitude && coordinates && coordinates instanceof Array) {
    if (isCoordsArray(coordinates)) {
      coordinates.forEach(coord => {
        if (coord instanceof Array) { // [lng, lat, alt?]
          coord[2] = altitude;
        } else if (coord instanceof Object) { // LatLng or Point
          coord.alt = altitude;
        }
      });
    } else {
      coordinates.forEach(coord => addAltitudeToCoordinates(coord, altitude));
    }
  }
}

/**
 * Add extrude and altitudeMode to a Point, LineString or Polygon tags inside a KML file.
 * The KML file should only contain one single instance of that tag.
 * 
 * @param {String} kml KML file as a string
 * @param {"absolute" | "relativeToGround" | "clampToGround" | "relativeToSeaFloor" | "clampToSeaFloor"} altitudeMode optional
 * @param {Boolean} extrude optional
 */
function insertAltitudeExtrudeToGeometryTag(kml, altitudeMode = "relativeToGround", extrude = true) {
  var tagName;
  if (kml.includes("<Point>")) {
    tagName = "Point";
  } else if (kml.includes("<LineString>")) {
    tagName = "LineString";
  } else if (kml.includes("<Polygon>")) {
    tagName = "Polygon";
  }

  if (kml && tagName) {
    var parts = kml.split(`<${tagName}>`);
    if (parts && parts.length > 1) {
      var ret = [parts[0]];

      // Loop in case of multiple of the same geometry tag
      for (var i = 1; i < parts.length; i++) {
        ret.push(`<${tagName}>`); // Opening tag
        ret.push(`<extrude>${extrude ? 1 : 0}</extrude>`);
        ret.push(`<altitudeMode>${altitudeMode}</altitudeMode>`);
        ret.push(parts[i]); // Contains closing tag and the rest
      }

      return ret.join("");
    }
  }
  return kml;
}

/**
 * Insert name and/or description to a tag inside a KML file.
 * The KML file should only contain one single instance of that tag.
 * 
 * @param {String} kml KML file as a string
 * @param {String} tagName Name of the tag where to insert
 * @param {String} name optional
 * @param {String} description optional
 */
function insertNameDescriptionToTag(kml, tagName, name = "", description = "") {
  if (kml && tagName) {
    var parts = kml.split(`<${tagName}>`);
    if (parts && parts.length > 1) {
      var ret = [parts[0]];

      ret.push(`<${tagName}>`); // Opening tag
      if (name) {
        ret.push(`<name>${name}</name>`);
      }
      if (description) {
        ret.push(`<description>${description}</description>`);
      }
      ret.push(parts[1]); // Contains closing tag and the rest

      return ret.join("");
    }
  }
  return kml;
}

/**
 * Extract a tag from a KML file. Only the first occurance of the tag will be returned.
 * Includes the opening and closing tags.
 * 
 * @param {String} kml KML file as a string
 * @param {String} tagName Tag name
 */
function getTagFromKml(kml, tagName) {
  if (kml && tagName) {
    tagName = tagName.replaceAll("<", "").replaceAll("/", "").replaceAll(">", "").trim();
    if (kml.includes(`<${tagName}>`) && kml.includes(`</${tagName}>`)) {
      var part = kml.split(`<${tagName}>`)[1];
      var content = part.split(`</${tagName}>`)[0];
      return `<${tagName}>${content}</${tagName}>`;
    }
  }
  return null;
}

/**
 * Converts a Leaflet layer or layerGroup to individual KMLs.
 * Include style and optional name and description of individual layers.
 * 
 * @param {L.Marker | L.Polyline | L.CircleMarker} layer
 * @param {"flight" | "contingency" | "buffer"} layerType optional
 * @returns {Array<String>} List of KMLs for each layer
 */
function layerToPartialKMLs(layer, layerType = "flight") {
  var kmls = [];
  if (layer) {
    if (layer instanceof L.LayerGroup) {
      layer.getLayers().forEach(_layer => kmls.push(layerToPartialKMLs(_layer, layerType)));
    } else {
      // Convert layer to GeoJson and add some style and additional properties
      var geojson = getGeoJson(layer);

      // Add altitude to coordinates, also set altitude in options in case only circles
      if (geojson && geojson.geometry && geojson.geometry.coordinates) {
        switch (layerType) {
          case "flight":
            addAltitudeToCoordinates(geojson.geometry.coordinates, SETTINGS.heightFlight);
            break;
          case "contingency":
            addAltitudeToCoordinates(geojson.geometry.coordinates, SETTINGS.heightContingency);
            break;
          case "buffer":
            addAltitudeToCoordinates(geojson.geometry.coordinates, SETTINGS.heightBuffer);
            break;
          default:
            break;
        }
      }

      // Convert to KML
      kmls = tokml(geojson, { simplestyle: true });

      // Add altitudeMode and extrude to geometry tag
      switch (layerType) {
        case "flight":
          kmls = insertAltitudeExtrudeToGeometryTag(kmls, SETTINGS.altitudeModeFlight, SETTINGS.extendToGround);
          break;
        case "contingency":
          kmls = insertAltitudeExtrudeToGeometryTag(kmls, SETTINGS.altitudeModeContingency, SETTINGS.extendToGround);
          break;
        case "buffer":
          kmls = insertAltitudeExtrudeToGeometryTag(kmls, SETTINGS.altitudeModeBuffer, SETTINGS.extendToGround);
          break;
        default:
          break;
      }

      // Add name and description to Placemark tag
      kmls = insertNameDescriptionToTag(kmls, "Placemark", layer.options.name, layer.options.description);
    }
  }
  return kmls;
}

const KmlStart = '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2">';

const styleRegex = /<(?:StyleMap|Style) id="(.+?)">.+?<\/(?:StyleMap|Style)>/g;

/**
 * Converts a Leaflet layer or layer group to KML. Adds style according to the simplestyle-spec.
 * Inserts name and description to individual layers if they are present in the layer options.
 * Adds name and description of the document if provided.
 * 
 * @param {L.Marker | L.Polyline | L.CircleMarker | L.LayerGroup} layer
 * @param {"flight" | "contingency" | "buffer"} layerType optional
 * @param {String} documentName optional
 * @param {String} documentDescription optional
 */
function layerToKML(layer, layerType = "flight", documentName = "", documentDescription = "") {
  var kmls = layerToPartialKMLs(layer, layerType);

  if (!kmls || kmls.length <= 0) { // Empty when layer contains no shapes to export
    return null;
  }

  // Convert single string to array
  if (typeof kmls === "string") {
    kmls = [kmls];
  }

  // Construct start of KML
  var documentKml = [KmlStart, "<Document>"];
  if (documentName) {
    documentKml.push(`<name>${documentName}</name>`);
  }
  if (documentDescription) {
    documentKml.push(`<description>${documentDescription}</description>`);
  }

  var styles = {};
  var placemarks = [];

  // Extract styles and Placemarks
  kmls.forEach(kml => {
    kml = kml.replaceAll("\n", " ")
      .replaceAll("\r", " ")
      .replaceAll("\t", " ")
      .replaceAll("  ", " ");

    // Get al style matches
    var styleMatches = kml.match(new RegExp(styleRegex));
    if (styleMatches) {
      styleMatches.forEach(match => {
        // Get id and full style
        var matches = (new RegExp(styleRegex)).exec(match);
        if (matches.length > 1) {
          // Don't add duplicates
          if (!Object.keys(styles).includes(matches[1])) {
            styles[matches[1]] = matches[0];
          }
        }
      });
    }

    // Only keep Placemark
    var placemark = getTagFromKml(kml, "Placemark");

    // Remove styles from placemark (should not be the case since styles are at same level as Placemark in Document)
    Object.keys(styles).forEach(key => {
      placemark.replaceAll(styles[key], "");
    });

    placemarks.push(placemark);
  });

  // Insert styles
  Object.keys(styles).forEach(key => documentKml.push(styles[key]));

  // Insert placemarks
  placemarks.forEach(placemark => documentKml.push(placemark));

  // Add end
  documentKml.push("</Document></kml>");

  return documentKml.join("");
}

const FLIGHT_ZONES_DOCUMENT_NAME = "Flight zones";
const CONTINGENCY_ZONES_DOCUMENT_NAME = "Contingency zones";
const BUFFER_ZONES_DOCUMENT_NAME = "Buffer zones";

/**
 * Exports the flight zone layers, contingency zone layers and buffer zone layers
 * to 3 KML documents inside 1 KML file.
 * 
 * @param {String} documentName optional
 * @param {String} documentDescription optional
 */
function exportToKML(documentName = "", documentDescription = "") {
  // Export flightZoneLayer to KML document
  var kmlFlightZone = layerToKML(flightZoneLayer, "flight", FLIGHT_ZONES_DOCUMENT_NAME);

  if (!kmlFlightZone) { // Empty when layer contains no shapes to export
    return null;
  }

  // Export contingencyZoneLayer to KML document
  var kmlContingencyZone = layerToKML(contingencyZoneLayer, "contingency", CONTINGENCY_ZONES_DOCUMENT_NAME);

  // Export bufferZoneLayer to KML document
  var kmlBufferZone = layerToKML(bufferZoneLayer, "buffer", BUFFER_ZONES_DOCUMENT_NAME);

  // Join the 3 documents together inside 1 parent KML document
  var documentKml = [KmlStart, "<Document>"];
  if (documentName) {
    documentKml.push(`<name>${documentName}</name>`);
  }
  if (documentDescription) {
    documentKml.push(`<description>${documentDescription}</description>`);
  }

  var kmls = [kmlFlightZone, kmlContingencyZone, kmlBufferZone];
  kmls.forEach(kml => documentKml.push(getTagFromKml(kml, "Document")));

  documentKml.push("</Document></kml>");
  return documentKml.join("");
}


/*
 ***********************************
 *           IMPORT KML            *
 ***********************************
 */

/**
 * Get all child nodes of a node that are of the specified tag type.
 * 
 * @param {Element} node XML node
 * @param {String} tagName Tag name
 * @returns {ChildNode[]}
 */
function getChildNodes(node, tagName) {
  const childNodes = [];
  if (node && tagName) {
    tagName = tagName.replaceAll("<", "").replaceAll("/", "").replaceAll(">", "").trim();
    node.childNodes.forEach(node => {
      if (node.nodeName === tagName) {
        childNodes.push(node);
      }
    });
  }
  return childNodes;
}

/**
 * Extract the Documents for the 3 zone layers from the KML file, if possible.
 * 
 * @param {XMLDocument} kmlXmlDoc KML file as XML document
 */
function getLayerDocuments(kmlXmlDoc) {
  // Get Document(s) at first/parent level
  const parentLevelDocuments = getChildNodes(kmlXmlDoc.documentElement, "Document");

  // Get child Documents of the first Document
  var childLevelDocuments = [];
  if (parentLevelDocuments.length >= 1) {
    childLevelDocuments = getChildNodes(parentLevelDocuments[0], "Document");
  } else {
    console.warn("Invalid Document structure inside KML file");
    return null;
  }

  // Determine the 3 zone layers, if possible
  var flightDocument, contingencyDocument, bufferDocument;
  if (childLevelDocuments.length == 3) {
    // Parent Document contains 3 child Documents, assume they are the 3 zone layers
    flightDocument = childLevelDocuments[0];
    contingencyDocument = childLevelDocuments[1];
    bufferDocument = childLevelDocuments[2];
  } else if (childLevelDocuments.length == 1) {
    // Parent Document contains 1 child Document, assume this is the flight zone layer and the others are missing
    console.warn("Only found one layer, assuming this is the flight zone layer and others are missing");
    flightDocument = childLevelDocuments[0];
    contingencyDocument = null;
    bufferDocument = null;
  } else if (parentLevelDocuments.length == 3) {
    // First Parent Document contains no child Documents, but there are 3 parent Documents, assume they are the 3 zone layers
    flightDocument = parentLevelDocuments[0];
    contingencyDocument = parentLevelDocuments[1];
    bufferDocument = parentLevelDocuments[2];
  } else {
    // Parent Document contains no child Documents, assume the parent is the flight zone layer and the others are missing
    console.warn("Only found one layer, assuming this is the flight zone layer and others are missing");
    flightDocument = parentLevelDocuments[0];
    contingencyDocument = null;
    bufferDocument = null;
  }

  // It is possible to check for the name tag of the Documents in the code above to determine what Document is which zone layer,
  //  but that would not work for KML files that are created outside of this tool (with Google Earth for example).

  return {
    flight: flightDocument,
    contingency: contingencyDocument,
    buffer: bufferDocument,
  };
}

/**
 * Flatten the XML tree of a node to a list and find the first occurance of a specific tag.
 * 
 * @param {Element} node XML node
 * @param {String} tagName Tag name
 * @returns {Element | null}
*/
function getFirstTag(node, tagName) {
  if (node && tagName) {
    tagName = tagName.replaceAll("<", "").replaceAll("/", "").replaceAll(">", "").trim();
    const all = node.querySelectorAll("*");
    const first = all.values().find(node => node.nodeName === tagName);
    if (first) {
      return first;
    }
  }
  return null;
}

/**
 * Get a Data tag from the ExtendedData of the node, if it has that tag.
 * Has the option to filter on a specific attribute of the tag as well.
 * 
 * @example
 * // With attributeName and attributeValue it will filter as follows
 * <ExtendedData>
 *  <Data {attributeName}="{attributeValue}">
 *    <value>100</value>
 *  </Data>
 * </ExtendedData>
 * @param {Element} node XML node
 * @param {String} attributeName Name of the attribute to filter on
 * @param {String} attributeValue Value of the attribute to filter on
 * @returns {Element | null}
 */
function getExtendedDataTag(node, attributeName, attributeValue) {
  const extendedData = getFirstTag(node, "ExtendedData");
  if (extendedData && attributeValue && attributeName) {
    const dataNodes = extendedData.querySelectorAll("Data");
    const match = dataNodes.values().find(dataNode => {
      const attr = dataNode.attributes.getNamedItem(attributeName);
      return (attr && attr.nodeValue === attributeValue);
    });
    if (match) {
      return match;
    }
  }
  return null;
}

/**
 * Updates the `SETTINGS` after importing a KML file, based on the file contents.
 * 
 * @param {String} fileName File name
 * @param {"kml" | "kmz"} fileType File type
 * @param {ChildNode} flightDocument XML Document node for the flight zone layer
 * @param {ChildNode} contingencyDocument XML Document node for the contingency zone layer
 * @param {ChildNode} bufferDocument XML Document node for the buffer zone layer
 */
function updateSettingsAfterFileImport(fileName, fileType, flightDocument, contingencyDocument, bufferDocument) {
  SETTINGS.fileName = fileName ? fileName : DEFAULT_fileName;
  SETTINGS.fileType = (fileType === "kml" || fileType === "kmz") ? fileType : DEFAULT_fileType;

  SETTINGS.extendToGround = DEFAULT_extendToGround;
  SETTINGS.altitudeMode = DEFAULT_altitudeMode;

  SETTINGS.altitudeModeFlight = DEFAULT_altitudeMode;
  SETTINGS.heightFlight = DEFAULT_heightFlight;

  SETTINGS.altitudeModeContingency = DEFAULT_altitudeMode;
  SETTINGS.heightContingency = DEFAULT_heightContingency;
  SETTINGS.widthContingency = DEFAULT_widthContingency;

  SETTINGS.altitudeModeBuffer = DEFAULT_altitudeMode;
  SETTINGS.heightBuffer = DEFAULT_heightBuffer;
  SETTINGS.widthBuffer = DEFAULT_widthBuffer;

  // Flight zone
  if (flightDocument) {
    // extendToGround - extrude
    const extrude = getFirstTag(flightDocument, "extrude");
    if (extrude) {
      const val = parseInt(extrude.innerHTML);
      if (typeof val === "number") {
        SETTINGS.extendToGround = !!val;
      }
    }

    // altitudeModeFlight
    const altitudeMode = getFirstTag(flightDocument, "altitudeMode");
    if (altitudeMode) {
      const val = altitudeMode.innerHTML;
      if (ALTITUDE_MODES.includes(val)) {
        SETTINGS.altitudeModeFlight = val;
      }
    }

    // heightFlight
    const heightFlight = getFirstTag(flightDocument, "coordinates");
    if (heightFlight) {
      const coords = heightFlight.innerHTML.replaceAll("\r", "").replaceAll("\n", "").trim();
      const coord = coords.split(" ").filter(el => !!el)[0];
      const alt = parseFloat(coord.split(",")[2]);
      if (alt) {
        SETTINGS.heightFlight = alt;
      }
    }
  }

  // Contingency zone
  if (contingencyDocument) {
    // altitudeModeContingency
    const altitudeMode = getFirstTag(contingencyDocument, "altitudeMode");
    if (altitudeMode) {
      const val = altitudeMode.innerHTML;
      if (ALTITUDE_MODES.includes(val)) {
        SETTINGS.altitudeModeContingency = val;
      }
    }

    // heightContingency
    const heightContingency = getFirstTag(contingencyDocument, "coordinates");
    if (heightContingency) {
      const coords = heightContingency.innerHTML.replaceAll("\r", "").replaceAll("\n", "").trim();
      const coord = coords.split(" ").filter(el => !!el)[0];
      const val = parseFloat(coord.split(",")[2]);
      if (val) {
        SETTINGS.heightContingency = val;
      }
    }

    // widthContingency
    const offsetTag = getExtendedDataTag(contingencyDocument, "name", "offset");
    if (offsetTag) {
      const val = parseFloat(offsetTag.firstElementChild.innerHTML);
      if (val) {
        SETTINGS.widthContingency = val;
      }
    }
  }

  // Buffer zone
  if (bufferDocument) {
    // altitudeModeBuffer
    const altitudeMode = getFirstTag(bufferDocument, "altitudeMode");
    if (altitudeMode) {
      const val = altitudeMode.innerHTML;
      if (ALTITUDE_MODES.includes(val)) {
        SETTINGS.altitudeModeBuffer = val;
      }
    }

    // heightBuffer
    const heightBuffer = getFirstTag(bufferDocument, "coordinates");
    if (heightBuffer) {
      const coords = heightBuffer.innerHTML.replaceAll("\r", "").replaceAll("\n", "").trim();
      const coord = coords.split(" ").filter(el => !!el)[0];
      const val = parseFloat(coord.split(",")[2]);
      if (val) {
        SETTINGS.heightBuffer = val;
      }
    }

    // widthBuffer
    const offsetTag = getExtendedDataTag(bufferDocument, "name", "offset");
    if (offsetTag) {
      const val = parseFloat(offsetTag.firstElementChild.innerHTML);
      if (val) {
        SETTINGS.widthBuffer = val;
      }
    }
  }

  // altitudeMode
  if (SETTINGS.altitudeModeFlight === SETTINGS.altitudeModeContingency && SETTINGS.altitudeModeFlight === SETTINGS.altitudeModeBuffer) {
    SETTINGS.altitudeMode = SETTINGS.altitudeModeFlight;
  } else {
    SETTINGS.altitudeMode = "mixed";
  }
}

/**
 * Converts a string of KML coordinates to Leaflet LatLngs.
 * 
 * @param {String} coords
 * @returns {L.LatLng | L.LatLng[] | null}
 */
function kmlCoordsToLatLng(coords) {
  if (coords) {
    coords = coords.replaceAll("\r", "").replaceAll("\n", "").trim();
    const _coordsArray = coords.split(" ");
    const coordsArray = _coordsArray.filter(el => !!el);
    if (coordsArray.length == 1) {
      const coord = coordsArray[0].split(",");
      const lng = parseFloat(coord[0]);
      const lat = parseFloat(coord[1]);
      const alt = parseFloat(coord[2]);
      if (lng && lat) {
        return {
          lat: lat,
          lng: lng,
          alt: alt ? alt : 0,
        };
      }
    } else if (coordsArray.length > 1) {
      const latlngs = [];
      coordsArray.forEach(coord => {
        const latlng = kmlCoordsToLatLng(coord);
        if (latlng) {
          latlngs.push(latlng);
        }
      });
      if (latlngs.length) {
        return latlngs;
      }
    }
  }
  return null;
}

/**
 * Import a Geometry shape to the flight zone layer.
 * 
 * @param {Element} shape XML node of the shape
 */
function importShape(shape) {
  if (shape) {
    if (shape.nodeName === "LineString") {
      // Line
      console.debug("Importing line");
      const coordsTag = getFirstTag(shape, "coordinates");
      if (coordsTag) {
        const latlngs = kmlCoordsToLatLng(coordsTag.innerHTML);
        const polyline = new L.PolylineLinked(latlngs);
        polyline.addTo(flightZoneLayer);
      }
    } else if (shape.nodeName === "Polygon") {
      // One of Polygon or Circle
      const centerNode = getExtendedDataTag(shape, "name", "center");
      const radiusNode = getExtendedDataTag(shape, "name", "radius");
      if (centerNode && radiusNode) {
        // Circle
        console.log("Importing circle");
        const _center = kmlCoordsToLatLng(centerNode.firstElementChild?.innerHTML ?? "");
        const _radius = parseFloat(radiusNode.firstElementChild?.innerHTML ?? "1");
        if (_center && !(_center instanceof Array) && _radius) {
          const circle = new L.CircleLinked(_center, { radius: _radius });
          circle.addTo(flightZoneLayer);
        }
      } else {
        // Polygon
        console.log("Importing polygon");
        const latlngs = [];
        const coordsTags = shape.querySelectorAll("coordinates");
        coordsTags.forEach(coordsTag => {
          const latlng = kmlCoordsToLatLng(coordsTag.innerHTML);
          if (latlng) {
            latlngs.push(latlng);
          }
        });
        const polygon = new L.PolygonLinked(latlngs);
        polygon.addTo(flightZoneLayer);
      }
    }
    // else: something unexpected, so ignore
  }
}

/**
 * Import a Placemark or a MultiGeometry shape to the flight zone layer.
 * 
 * @param {Element} placemark XML node of the Placemark
 */
function importPlacemark(placemark) {
  // Possible Placemark types: Point, LineString, Polygon, MultiGeometry
  // Possible MultiGeometry types: Point, LineString, Polygon
  // 
  // Processing shape in Placemark:
  //  Point: not used, so ignore
  //  LineString: convert to Polyline
  //  Polygon: check if it center and radius in ExtendedData
  //    yes: (Circle) convert to Circle; using center and radius
  //    no: (Polygon) convert to Polygon; add every coordinates to array of LatLngs
  //  MultiGeometry: for all shapes inside
  //    process them the same way as the shape in a Placemark, but add them as separate shapes

  if (placemark) {
    // Extract ExtendedData to inject in shape
    const extendedData = getChildNodes(placemark, "ExtendedData");
    var extData = null;
    if (extendedData.length) {
      extData = extendedData[0];
    }

    // MultiGeometry
    const multis = getChildNodes(placemark, "MultiGeometry");
    if (multis.length) {
      multis.forEach(el => {
        if (extData) {
          // Inject ExtendedData of Placemark so containing shapes have access to it
          el.appendChild(extData);
        }
        importPlacemark(el);
      });
      return;
    }

    // Point - ignore

    // LineString
    const linestrings = getChildNodes(placemark, "LineString");
    if (linestrings.length) {
      linestrings.forEach(el => importShape(el));
      return;
    }

    // Polygon
    const polygons = getChildNodes(placemark, "Polygon");
    if (polygons.length) {
      polygons.forEach(el => {
        if (extData) {
          // Inject ExtendedData of Placemark in case the polygon is a circle
          el.appendChild(extData);
        }
        importShape(el);
      });
      return;
    }
  }
}

/**
 * Import a KML file by extracting all settings and adding all flight zone shapes to the map.
 * 
 * @param {String} kml KML file as a string
 * @param {String} fileName File name, used for updating the `SETTINGS`
 * @param {"kml" | "kmz"} fileType File type, used for updating the `SETTINGS`
 */
function importKML(kml, fileName, fileType) {
  // Parse KML to XML document for easier parsing
  const xmlDoc = (new DOMParser()).parseFromString(kml, "text/xml");
  if (!xmlDoc || xmlDoc.documentElement.nodeName !== "kml") {
    console.warn("Invalid XML inside KML file");
    return;
  }

  // Get the 3 zone layer Documents
  const layers = getLayerDocuments(xmlDoc);
  if (!layers || !layers.flight) {
    console.warn("Invalid XML inside KML file");
    return;
  }

  // Clear the contents of the zone layers
  flightZoneLayer.clearLayers();
  contingencyZoneLayer.clearLayers();
  bufferZoneLayer.clearLayers();

  // Determine all settings or use defaults for missing ones
  updateSettingsAfterFileImport(fileName, fileType, layers.flight, layers.contingency, layers.buffer);
  updateExportForm();

  // Add all flight zone shapes to the map, buffer zones will be added automatically
  const placemarks = getChildNodes(layers.flight, "Placemark");
  placemarks.forEach(placemark => importPlacemark(placemark));
}


/*
 ***********************************
 *        SETTINGS SIDEBAR         *
 ***********************************
 */

// Sidebar control
L.Control.SettingsSidebarControl = L.Control.extend({
  options: {
    position: "topright",
  },

  open: true,

  onAdd: function (_map) {
    var container = L.DomUtil.create("div", "control-settings-sidebar leaflet-bar");
    L.DomEvent.disableClickPropagation(container);

    this.link = L.DomUtil.create("a", "", container);
    this.link.title = "Close sidebar";

    this.img = L.DomUtil.create("img", "", this.link);
    this.img.src = "img/gear.svg";
    this.img.alt = "Close";

    L.DomEvent.on(this.link, "click", function (event) {
      L.DomEvent.stop(event);

      if (this.open) {
        // Close the sidebar
        document.getElementById("sidebar").classList.add("hidden");
        document.documentElement.style.setProperty("--sidebar-width", "0px");
        this.link.title = "Open sidebar";
        this.img.alt = "Open";
      } else {
        // Open the sidebar
        document.getElementById("sidebar").classList.remove("hidden");
        document.documentElement.style.removeProperty("--sidebar-width");
        this.link.title = "Close sidebar";
        this.img.alt = "Close";
      }
      this.open = !this.open;
      _map.invalidateSize();
    }, this);

    return container;
  },
});

const settingsSidebarControl = new L.Control.SettingsSidebarControl();

function addSettingsSidebarControl() { // To be done on map load
  map.addControl(settingsSidebarControl);
}

// Sidebar close button
const sidebarClose = document.getElementById("sidebarClose");

sidebarClose.addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  settingsSidebarControl.link.click();
});

// If small screen size, start with sidebar closed
if (window.screen.width <= 450) {
  sidebarClose.click();
}

// Input elements of the import form
const body = document.getElementsByTagName("body")[0];
const importForm = document.getElementById("importForm");
const dropzone = document.getElementById("dropzone");
const fileElem = document.getElementById("fileElem");

// Input elements of the export form
const filename = document.getElementById("filename");
const filetype = document.getElementById("filetype");
const widthContingency = document.getElementById("widthContingency");
const widthBuffer = document.getElementById("widthBuffer");
const heightFlight = document.getElementById("heightFlight");
const heightContingency = document.getElementById("heightContingency");
const heightBuffer = document.getElementById("heightBuffer");
const altitudeModeFlight = document.getElementById("altitudeModeFlight");
const altitudeModeContingency = document.getElementById("altitudeModeContingency");
const altitudeModeBuffer = document.getElementById("altitudeModeBuffer");
const altitudeMode = document.getElementById("altitudeMode");
const extendToGround = document.getElementById("extendToGround");
const exportBtn = document.getElementById("exportButton");

// Configure dropdowns for height reference
[altitudeModeFlight, altitudeModeContingency, altitudeModeBuffer, altitudeMode].forEach((el) => {
  for (let i = 0; i < ALTITUDE_MODES.length; i++) {
    if (ALTITUDE_MODES[i] === "mixed" && el !== altitudeMode) {
      continue;
    }

    var option = document.createElement("option");
    option.value = ALTITUDE_MODES[i];
    option.innerHTML = ALTITUDE_TEXTS[i];
  
    el.appendChild(option);
  }
});

/**
 * Update all the altitude mode selectors when one of them changes.
 * 
 * @param {InputEvent} event
 */
function handleAltitudeModeChange(event) {
  if (event.target === altitudeMode && event.target.value !== "mixed") {
    // General altitude mode changed
    altitudeModeFlight.value = event.target.value;
    altitudeModeContingency.value = event.target.value;
    altitudeModeBuffer.value = event.target.value;
  } else {
    // Individual altitude mode changed
    if ((altitudeModeFlight.value === altitudeModeContingency.value) && (altitudeModeFlight.value === altitudeModeBuffer.value)) {
      // All individual modes are the same now
      altitudeMode.value = event.target.value;
    } else {
      // Individual modes are mixed
      altitudeMode.value = "mixed";
    }
  }

  SETTINGS.altitudeMode = altitudeMode.value;
  SETTINGS.altitudeModeFlight = altitudeModeFlight.value;
  SETTINGS.altitudeModeContingency = altitudeModeContingency.value;
  SETTINGS.altitudeModeBuffer = altitudeModeBuffer.value;
}

/**
 * Set export form content based on the `SETTINGS`.
 */
function updateExportForm() {
  filename.value = SETTINGS.fileName;
  filetype.value = SETTINGS.fileType;
  widthContingency.value = SETTINGS.widthContingency;
  widthBuffer.value = SETTINGS.widthBuffer;
  heightFlight.value = SETTINGS.heightFlight;
  heightContingency.value = SETTINGS.heightContingency;
  heightBuffer.value = SETTINGS.heightBuffer;
  altitudeModeFlight.value = SETTINGS.altitudeModeFlight;
  altitudeModeContingency.value = SETTINGS.altitudeModeContingency;
  altitudeModeBuffer.value = SETTINGS.altitudeModeBuffer;
  altitudeMode.value = SETTINGS.altitudeMode;
  extendToGround.checked = SETTINGS.extendToGround;
  exportBtn.value = "Export to " + SETTINGS.fileType.toUpperCase();
}

function validNumberValue(value) {
  var newValue = parseFloat(value);
  if (newValue != null && newValue != Number.NaN && newValue >= 0) {
    return newValue
  }
  return 0; // fallback value
}

/**
 * Generate KML/KMZ file and download it.
 */
async function exportToFile() {
  // Generate KML file
  var kml = exportToKML(SETTINGS.fileName);
  if (!kml) { // Empty when layer contains no shapes to export
    console.warn("Layer is empty, nothing to export");
    alert("There are no shapes to export!");
    return;
  }
  var file = new Blob([kml], { type: "application/vnd.google-earth.kml+xml" });

  if (SETTINGS.fileType === "kmz") {
    // Zip KML and create KMZ file
    var zipWrite = new zip.ZipWriter(new zip.BlobWriter("application/vnd.google-earth.kmz"));
    await zipWrite.add("doc.kml", new zip.TextReader(kml));
    var zipFile = await zipWrite.close();

    // Create ObjectURL and click it to download the KMZ file
    var a = document.createElement("a");
    a.href = URL.createObjectURL(zipFile);
    a.download = SETTINGS.fileName + "." + SETTINGS.fileType;
    a.click();
    URL.revokeObjectURL(a.href);
  } else { // SETTINGS.fileType === "kml"
    // Create ObjectURL and click it to download the KML file
    var a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = SETTINGS.fileName + "." + SETTINGS.fileType;
    a.click();
    URL.revokeObjectURL(a.href);
  }
}

/**
 * Handle files after files are dropped or after file selection.
 * 
 * @param {FileList} fileList
 */
async function handleFileUpload(fileList) {
  if (!fileList.length) {
    return;
  }

  // Only allow 1 file (if multiple files supported, then loop over all files in fileList)
  const file = fileList[0];

  // Get filename without extension
  const idxLastDot = file.name.lastIndexOf(".");
  const ext = file.name.slice(idxLastDot);
  const fileName = file.name.replace(ext, "");

  if (file.type === "application/vnd.google-earth.kml+xml" || ext.includes("kml")) {
    // KML
    const fileReader = new FileReader();
    fileReader.addEventListener("load", (event) => {
      if (!fileReader.result) {
        console.warn("Empty KML file");
        return;
      }
      importKML(fileReader.result, fileName, "kml");
    });
    fileReader.readAsText(file);
  } else if (file.type === "application/vnd.google-earth.kmz" || ext.includes("kmz")) {
    // KMZ
    const zipReader = new zip.ZipReader(new zip.BlobReader(file));
    const entries = await zipReader.getEntries();
    if (entries.length) {
      for (var j = 0; j < entries.length; j++) {
        // KML file inside KMZ
        const text = await entries[j].getData(new zip.TextWriter());
        if (!text) {
          console.warn("Empty KML file \"" + entries[j].filename + "\" inside the KMZ file");
          return;
        }
        importKML(text, fileName, "kmz");
      }
    } else {
      console.warn("No files inside the KMZ file");
    }
    await zipReader.close();
  } else if (file.type === "application/json") {
    const fileReader = new FileReader();
    fileReader.addEventListener("load", (event) => {
      if (!fileReader.result) {
        console.warn("Empty JSON file");
        return;
      }
      uploadIndexedDB(fileReader.result);
    });
    fileReader.readAsText(file);
  } else {
    // Other file types
    console.warn("Only .kml and .kmz files are supported");
    alert("Only .kml and .kmz files are supported");
  }
}

// Handle interactions with the import form
fileElem.addEventListener("change", (event) => {
  handleFileUpload(event.target.files);
});
importForm.addEventListener("click", (event) => {
  if (fileElem) {
    fileElem.click();
  }
});
body.addEventListener("dragenter", (event) => {
  event.stopPropagation();
  event.preventDefault();
  dropzone.classList.add("dropzone-highlight");
});
body.addEventListener("dragover", (event) => {
  event.stopPropagation();
  event.preventDefault();
});
body.addEventListener("drop", (event) => {
  event.stopPropagation();
  event.preventDefault();
  dropzone.classList.remove("dropzone-highlight");
  handleFileUpload(event.dataTransfer.files);
});

// Handle interactions with the export form, update the value in `SETTINGS` that was changed in the form
filename.addEventListener("change", (event) => {
  SETTINGS.fileName = event.target.value;
});
filetype.addEventListener("change", (event) => {
  if (!(event.target.value === "kml" || event.target.value === "kmz")) {
    event.target.value = "kml"; // Set default value
  }
  SETTINGS.fileType = event.target.value;
  exportBtn.value = "Export to " + event.target.value.toUpperCase();
});
widthContingency.addEventListener("input", (event) => {
  SETTINGS.widthContingency = validNumberValue(event.target.value);
  event.target.value = SETTINGS.widthContingency; // Update input in case of default value
  flightZoneLayer.eachLayer((layer) => layer.redraw()); // Trigger redraw() on all flight zone shapes
});
widthBuffer.addEventListener("input", (event) => {
  SETTINGS.widthBuffer = validNumberValue(event.target.value);
  event.target.value = SETTINGS.widthBuffer; // Update input in case of default value
  flightZoneLayer.eachLayer((layer) => layer.redraw()); // Trigger redraw() on all flight zone shapes
});
heightFlight.addEventListener("change", (event) => {
  SETTINGS.heightFlight = validNumberValue(event.target.value);
  event.target.value = SETTINGS.heightFlight; // Update input in case of default value
});
heightContingency.addEventListener("change", (event) => {
  SETTINGS.heightContingency = validNumberValue(event.target.value);
  event.target.value = SETTINGS.heightContingency; // Update input in case of default value
});
heightBuffer.addEventListener("change", (event) => {
  SETTINGS.heightBuffer = validNumberValue(event.target.value);
  event.target.value = SETTINGS.heightBuffer; // Update input in case of default value
});
altitudeModeFlight.addEventListener("change", handleAltitudeModeChange);
altitudeModeContingency.addEventListener("change", handleAltitudeModeChange);
altitudeModeBuffer.addEventListener("change", handleAltitudeModeChange);
altitudeMode.addEventListener("change", handleAltitudeModeChange);
extendToGround.addEventListener("change", (event) => {
  SETTINGS.extendToGround = event.target.checked;
});
exportBtn.addEventListener("click", exportToFile);

// Set form content based on initial option values
updateExportForm();


/*
 ***********************************
 *        CUSTOM MAP THINGS        *
 ***********************************
 */


/* Scale control */
function addScaleControl() { // To be done on map load
  L.control.scale().addTo(map);
}


/* Measure control */
const polylineMeasure = L.control.polylineMeasure({
  position: "topright",
  clearMeasurementsOnStop: false,
  tooltipTextFinish: "Click to <b>finish line</b><br>",
  tooltipTextDelete: "Press <kbd>Shift</kbd> and click to <b>delete point</b>",
  tooltipTextMove: "Click and drag to <b>move point</b><br>",
  tooltipTextResume: "<br>Press <kbd>Ctrl</kbd> and click to <b>resume line</b>",
  tooltipTextAdd: "Press <kbd>Ctrl</kbd> and click to <b>add point</b>",
  measureControlTitleOn: "Turn on measuring",
  measureControlTitleOff: "Turn off measuring",
  measureControlLabel: '<img src="img/ruler.svg" alt="ruler">',
  showClearControl: true,
});

function addPolylineMeasureControl() { // To be done on map load
  polylineMeasure.addTo(map);

  // Toggle "measuringMode" flag to disable popups during measuring
  map.on("polylinemeasure:toggle", () => _measuringMode = polylineMeasure._measuring);

  // // Disable measuring when starting to draw
  // map.on("editable:drawing:start", () => { if (polylineMeasure._measuring) polylineMeasure._toggleMeasure(); });
}

function addPolylineMeasurePopulationDensityHack() {
  // FIXME
  // Hack: Hide PopulationDensityLayer when starting measurement and stop measuring when showing PopulationDensityLayer
  //  because there is a problem with this layer that it sometimes does not propagate clicks, but sometimes it doesn't receive clicks
  map.on("polylinemeasure:toggle", () => {
    if (polylineMeasure._measuring) {
      map.removeLayer(populationDensityLayer);
      styleOverlayCheckboxes();
    }
  });
  populationDensityLayer.on("add", () => {
    if (polylineMeasure._measuring) {
      polylineMeasure._toggleMeasure();
    }
  });
}


/* Surface height */

// Show surface height of the location when clicking on the map
const surfaceHeightManager = new SurfaceHeightManager(map);

function addSurfaceHeightManager() { // To be done on map load
  map.on("click", (event) => {
    if (!cannotShowPopup()) {
      const popup = L.popup().setLatLng(event.latlng).openOn(map);
      surfaceHeightManager.setHeightTextOnPopup(event.latlng, popup);
    }
  });
}


/* Event forwarder */

// Add EventForwarder to forward events that would otherwise be blocked/stopped by top Canvas layer
const eventForwarder = new L.eventForwarder({
  map: map,
  events: {
    click: true,
  },
  throttleMs: 100,
  throttleOptions: {
    leading: true,
    trailing: false,
  },
});
eventForwarder.enable();

function registerEditableSuppressEventForwarder() { // To be done on map load
  /*
   * When using Event forwarder, it should be disabled when drawing
   * otherwise the drawing mode will stop (after 2-3 clicks), before it should stop
   */
  map.on("editable:drawing:start", () => eventForwarder.disable());
  map.on("editable:drawing:end", () => eventForwarder.enable());
}


/* NOTAMS */

// Create instance of NotamProcessor to handle NOTAM messages
const notamProcessor = new NotamProcessor();

// Create Leaflet Control for viewing future NOTAMS
const notamFutureControl = L.control.notamFuture({
  position: 'bottomleft',
  notamProcessor: notamProcessor,
  activeGeozonesLayer: notamActiveGeozoneLayer,
  newGeozonesLayer: notamNewGeozoneLayer,
});

function addNotamFutureControl() { // To be done on map load
  notamFutureControl.addTo(map);
}

// Sync notamGeozoneLayer to geozoneOverrideLayer and hide/show NotamFutureControl when layer is hidden/shown
notamActiveGeozoneLayer.on("add", (event) => {
  notamNewGeozoneLayer.addTo(map);
  notamFutureControl.addTo(map);
});
notamActiveGeozoneLayer.on("remove", (event) => {
  notamNewGeozoneLayer.removeFrom(map);
  notamFutureControl.remove();
});

/**
 * Parse the NOTAMS response after getting the data from the API.
 */
async function parseNotams() {
  if (await notamProcessor.parseNotams()) {
    // Always do both to sync notamNewGeozoneLayer to notamActiveGeozoneLayer
    notamActiveGeozoneLayer.addData(notamProcessor.geozones);
    notamNewGeozoneLayer.addData(notamProcessor.geozonesDefinedByNotams);
  }
}


/* Population density */

// Leaflet Control for a legend for the population density layer
L.Control.PopulationDensityLegend = L.Control.extend({
  options: {
    position: "bottomleft",
  },

  onAdd: function (_map) {
    var div = L.DomUtil.create('div', 'control-population-density-legend info');
    var grades = [1, 250, 1000, 2000, 5000];
    var labels = [];

    // Loop through our density intervals and generate a label with a colored square for each interval
    for (var i = -1; i < grades.length; i++) {
      var from = grades[i];
      var to = grades[i + 1];

      labels.push(`<i style="background: ${getColor(from + 1)};"></i> ${from ? from : '<'}${(from && to) ? "&ndash;" : ""}${to ? to : '+'}`);
    }
    div.innerHTML = labels.join('<br>');
    return div;
  },
});

const populationDensityLegend = new L.Control.PopulationDensityLegend();

// Hide/show PopulationDensityLegend when population density layer is hidden/shown
populationDensityLayer.on("add", (event) => populationDensityLegend.addTo(map));
populationDensityLayer.on("remove", (event) => populationDensityLegend.remove(map));


/*
 ***********************************
 *         DATA AQUISITION         *
 ***********************************
 */

const datasetsDB = new DBDatasets();

// Functions to get datasets
async function timeout(ms) {
  return new Promise(res => setTimeout(res, ms));
}

/**
 * 
 * @param {String} url 
 * @param {"GET" | "POST" | "PUT" | "DELETE"} method 
 * @param {any} body 
 * @returns 
 */
async function fetchRetry(url, method = "GET", body = null) {
  var response;
  if (method == "GET") {
    response = await fetch(url);
  } else {
    response = await fetch(url, { method: method, body: body });
  }

  var status = response.status;
  // Retry after random delay when rate limited
  if (status == 429) { // 429 (Too Many Requests)
    response = null;
    
    // OverPass has strict rate limits so try again later
    var delay = 30 + Math.random() * 150; // 0.5 - 3 min delay
    console.warn("Too Many Requests, trying again in " + Math.round(delay) + " seconds");
    delay = delay * 1000;

    await timeout(delay);

    console.warn("Trying again");
    if (method == "GET") {
      response = await fetch(url);
    } else {
      response = await fetch(url, { method: method, body: body });
    }
  }

  return response;
}

/**
 * 
 * @param {String} filterString 
 * @returns 
 */
async function fetchRetryOverpass(filterString) {
  const offset = OVERPASS_URL_OFFSET;
  OVERPASS_URL_OFFSET = (OVERPASS_URL_OFFSET + 1) % OVERPASS_URLS.length;

  const urlList = [];
  for (var i = 0; i < OVERPASS_URLS.length; i++) {
    const idx = (i + offset) % OVERPASS_URLS.length;
    urlList.push(OVERPASS_URLS[idx]);
  }

  const q = "[out:json][maxsize:64Mi][timeout:45];"
    + 'area["name"="België / Belgique / Belgien"]->.belgie;'
    + filterString
    + "out geom;";
  const body = encode("data", q);

  // Loop all urls and try one by one until success
  for (var i = 0; i < urlList.length; i++) {
    var response = await fetchRetry(urlList[i], "POST", body);
    console.log(response);
    if (response.ok) {
      return response;
    }
  }

  return null;
}

// FIXME: api moved, no longer accessible
async function getNotams() {
  var data;

  var res;
  var offset = 0;
  do {
    res = await (await fetchRetry(NOTAM_URL + "&resultOffset=" + offset)).json();
    if (!data) {
      data = res;
    } else if (res?.features.length) {
      offset += res.features.length;
      data.features = data.features.concat(res.features);
    }
  } while (res?.exceededTransferLimit);

  // Cache fetched data in IndexedDB
  if (data && data.features.length > 0) {
    datasetsDB.addJob({
      type: EJobType.UpdateDataset,
      params: {
        name: NOTAM_DATASET_NAME,
        validTimeHours: NOTAM_CACHE_TIME,
        value: data,
      },
    });
  }

  return data;
}

// FIXME: api moved, no longer accessible
async function getGeozones() {
  const response = await (await fetchRetry(GEOZONE_URL)).json();

  // Sort geozones descending by area
  // so the biggest one gets added first and is the bottom element
  /**
   * Geozones are sorted ascending by area by the API when "&orderByFields=Shape__Area" is included in the URL
   *  so only need to reverse the results to get them sorted descending
   */
  if (response) {
    response.features.reverse();
    // response.features.sort((a, b) => b.properties.Shape__Area - a.properties.Shape__Area)
  }

  // Cache fetched data in IndexedDB
  if (response && response.features.length > 0) {
    datasetsDB.addJob({
      type: EJobType.UpdateDataset,
      params: {
        name: GEOZONE_DATASET_NAME,
        validTimeHours: GEOZONE_CACHE_TIME,
        value: response,
      },
    });
  }

  return response;
}

async function getRailways() {
  const response = await (await fetchRetry(RAILWAY_URL)).json();

  // New object that will contain all the railway sections that are not deleted
  const geojson = { type: "FeatureCollection", features: [] };

  // Fix missing labels for railway sections
  for (let i = 0; i < response.features.length; i++) {
    if (RAILWAY_DELETE[response.features[i].properties["ls_id"]]) {
      // Check first if this section should be deleted
      continue;
    } else if (/\d+.*?L\/\d+/.test(response.features[i].properties["label"])) {
      // Filter out all non-mainline railway sections
      continue;
    } else if (RAILWAY_FIX[response.features[i].properties["ls_id"]]) {
      // Apply fix for missing label
      response.features[i].properties["label"] = RAILWAY_FIX[response.features[i].properties["ls_id"]]
    }
    // Include section in new object if it's not deleted
    geojson.features.push(response.features[i]);
  }

  // Cache fetched data in IndexedDB
  if (geojson && geojson.features.length > 0) {
    datasetsDB.addJob({
      type: EJobType.UpdateDataset,
      params: {
        name: RAILWAY_DATASET_NAME,
        validTimeHours: RAILWAY_CACHE_TIME,
        value: geojson,
      },
    });
  }

  return geojson;
}

async function getHighVoltageLines() {
  // Fetch data
  const q = 'way["power"="line"](area.belgie);';
  const response = await (await fetchRetryOverpass(q)).json();
  const geojson = osmtogeojson(response, { flatProperties: true });

  // Strip non-essential data
  for (let i = 0; i < geojson.features.length; i++) {
    geojson.features[i].properties = {};
  }

  // Cache fetched data in IndexedDB
  if (geojson && geojson.features.length > 0) {
    datasetsDB.addJob({
      type: EJobType.UpdateDataset,
      params: {
        name: HIGH_VOLTAGE_LINE_DATASET_NAME,
        validTimeHours: HIGH_VOLTAGE_LINE_CACHE_TIME,
        value: geojson,
      },
    });
  }

  return geojson;
}

async function getCellTowers() {
  // Fetch data
  const q = '( node["ref:BE:BIPT"](area.belgie); node["communication:gsm-r"]["operator"="Infrabel"](area.belgie); node["tower:type"="communication"](area.belgie); );';
  const response = await (await fetchRetryOverpass(q)).json();
  const geojson = osmtogeojson(response, { flatProperties: true });

  // Strip non-essential data
  for (let i = 0; i < geojson.features.length; i++) {
    const gfp = geojson.features[i].properties;

    var new_properties = {};
    if (gfp["operator"]) new_properties["operator"] = gfp["operator"];
    if (gfp["communication:gsm-r"]) new_properties["communication:gsm-r"] = gfp["communication:gsm-r"];
    for (var key in gfp) {
      if (key.startsWith("ref:BE:")) {
        new_properties[key] = "";
      }
    }
    if (gfp["height"]) new_properties["height"] = gfp["height"].replaceAll(' ', '').replaceAll('m', '');

    geojson.features[i].properties = new_properties;
  }

  // Cache fetched data in IndexedDB
  if (geojson && geojson.features.length > 0) {
    datasetsDB.addJob({
      type: EJobType.UpdateDataset,
      params: {
        name: CELL_TOWER_DATASET_NAME,
        validTimeHours: CELL_TOWER_CACHE_TIME,
        value: geojson,
      },
    });
  }

  return geojson;
}

async function getWindTurbines() {
  // Fetch data
  const q = 'node["generator:source"="wind"](area.belgie);';
  const response = await (await fetchRetryOverpass(q)).json();
  const geojson = osmtogeojson(response, { flatProperties: true });

  // Strip non-essential data
  for (let i = 0; i < geojson.features.length; i++) {
    const gfp = geojson.features[i].properties;

    var new_properties = {};
    if (gfp["height"]) new_properties["height"] = gfp["height"].replaceAll(' ', '').replaceAll('m', '');
    if (gfp["height:hub"]) new_properties["height:hub"] = gfp["height:hub"].replaceAll(' ', '').replaceAll('m', '');
    if (gfp["rotor:diameter"]) new_properties["rotor:diameter"] = gfp["rotor:diameter"].replaceAll(' ', '').replaceAll('m', '');

    geojson.features[i].properties = new_properties;
  }

  // Cache fetched data in IndexedDB
  if (geojson && geojson.features.length > 0) {
    datasetsDB.addJob({
      type: EJobType.UpdateDataset,
      params: {
        name: WIND_TURBINE_DATASET_NAME,
        validTimeHours: WIND_TURBINE_CACHE_TIME,
        value: geojson,
      },
    });
  }

  return geojson;
}

async function getObstacles() {
  // Buildings (offices, appartments) that are tall
  // nw["building"="office"]["building:levels"]["building:levels"!="1"]["building:levels"!="2"]["building:levels"!="3"]["building:levels"!="4"]["building:levels"!="5"]["building:levels"!="6"]["building:levels"!="7"]["building:levels"!="8"]["building:levels"!="9"](area.belgie);
  // nw["building"="apartments"]["building:levels"]["building:levels"!="1"]["building:levels"!="2"]["building:levels"!="3"]["building:levels"!="4"]["building:levels"!="5"]["building:levels"!="6"]["building:levels"!="7"]["building:levels"!="8"]["building:levels"!="9"](area.belgie);

  const rawGeojson = { type: "FeatureCollection", features: [] };
  const geojson = { type: "FeatureCollection", features: [] };

  /**
   * Towers
   */
  // Fetch data
  const q1 = 'nw["man_made"="tower"](area.belgie);';
  const response1 = await (await fetchRetryOverpass(q1)).json();
  const geojson1 = osmtogeojson(response1, { flatProperties: true });

  // Combine individual results
  if (geojson1 && geojson1.features) {
    rawGeojson.features = rawGeojson.features.concat(geojson1.features);
  }

  /**
   * Chimneys, Cranes, Water towers, Antennas, Communication towers
   */
  // Fetch data
  const q2 = [
    '(',
    // Chimneys
    'nw["man_made"="chimney"](area.belgie);',
    // Cranes
    'nw["man_made"="crane"](area.belgie);',
    // Water towers
    'nw["man_made"="water_tower"](area.belgie);',
    'nw["building"="water_tower"](area.belgie);',
    // Antennas
    'nw["man_made"="antenna"][!"ref:BE:BIPT"](area.belgie);',
    // Communication towers
    'nw["tower:type"="communication"][!"ref:BE:BIPT"](area.belgie);',
    'nw["communication:radio"](area.belgie);',
    'nw["communication:television"](area.belgie);',
    ');'
  ].join(' ');
  const response2 = await (await fetchRetryOverpass(q2)).json();
  const geojson2 = osmtogeojson(response2, { flatProperties: true });

  // Combine individual results
  if (geojson2 && geojson2.features) {
    rawGeojson.features = rawGeojson.features.concat(geojson2.features);
  }

  /**
   * Churches, Cathedrals
   */
  // Fetch data
  const q3 = '( nw["building"="church"](area.belgie); nw["building"="cathedral"](area.belgie); );';
  const response3 = await (await fetchRetryOverpass(q3)).json();
  const geojson3 = osmtogeojson(response3, { flatProperties: true });

  // Combine individual results
  if (geojson3 && geojson3.features) {
    rawGeojson.features = rawGeojson.features.concat(geojson3.features);
  }

  var addedIds = {};

  // We can combine all data before stripping, because we will do the same for all data
  // Strip non-essential data
  for (let i = 0; i < rawGeojson.features.length; i++) {
    const gfid = rawGeojson.features[i].id;
    const gfp = rawGeojson.features[i].properties;

    // Check for duplicates
    if (addedIds[gfid]) {
      continue;
    } else {
      addedIds[gfid] = 1;
    }

    var new_properties = {};
    if (gfp["man_made"]) new_properties["man_made"] = gfp["man_made"];
    if (gfp["building"]) new_properties["building"] = gfp["building"];
    if (gfp["tower:type"]) new_properties["tower:type"] = gfp["tower:type"];
    if (gfp["communication:radio"]) new_properties["communication:radio"] = gfp["communication:radio"];
    if (gfp["communication:television"]) new_properties["communication:television"] = gfp["communication:television"];
    if (gfp["height"]) new_properties["height"] = gfp["height"].replaceAll(' ', '').replaceAll('m', '');

    rawGeojson.features[i].properties = new_properties;

    // Transform "way" features to a point
    if (gfid.startsWith("way/")) {
      /**
       * GeoJson coordinates are [lng, lat] but Leaflet wants L.LatLng ( so [lat, lng] or { lat, lng } )
       * so the coordinates of the bounds and center are the wrong way around
       * (L.getCenter.lat = GeoJson.lng and L.getCenter.lng = GeoJson.lat)
       * We need to flip the lat and lng in the end, because our layer is L.GeoJson
       * so it expects coordinates in [lng, lat], which is [L.getCenter.lat, L.getCenter.lng]
       */
      const layer = L.polygon(rawGeojson.features[i].geometry.coordinates, { stroke: false, fill: false });
      const center = layer.getBounds().getCenter();
      const coordinates = [center.lat, center.lng];

      rawGeojson.features[i].geometry = {
        type: "Point",
        coordinates: coordinates,
      };
    }

    geojson.features.push(rawGeojson.features[i]);
  }

  // Cache fetched data in IndexedDB
  if (geojson && geojson.features.length > 0) {
    datasetsDB.addJob({
      type: EJobType.UpdateDataset,
      params: {
        name: OBSTACLES_DATASET_NAME,
        validTimeHours: OBSTACLES_CACHE_TIME,
        value: geojson,
      },
    });
  }

  return geojson;
}

async function getLocationNames() {
  /**
   * Town names
   */
  // Fetch data
  const q = [
    '(',
    'node["place"="city"](area.belgie);',
    'node["place"="borough"](area.belgie);',
    'node["place"="suburb"](area.belgie);',
    'node["place"="town"](area.belgie);',
    'node["place"="village"](area.belgie);',
    ');'
  ].join(' ');
  const response = await (await fetchRetryOverpass(q)).json();
  const geojson = osmtogeojson(response, { flatProperties: true });

  // Strip non-essential data
  for (let i = 0; i < geojson.features.length; i++) {
    const gfp = geojson.features[i].properties;
    if (!gfp["name"]) continue;

    var new_properties = {};
    if (gfp["name"]) new_properties["name"] = gfp["name"];
    if (gfp["name:nl"]) new_properties["name:nl"] = gfp["name:nl"];
    if (gfp["name:fr"]) new_properties["name:fr"] = gfp["name:fr"];
    if (gfp["postal_code"]) new_properties["postal_code"] = gfp["postal_code"];

    geojson.features[i].properties = new_properties;
  }

  /**
   * Station names
   */
  // Fetch data
  const q2 = '( node["railway"="halt"]["operator"="NMBS/SNCB"](area.belgie); node["railway"="station"]["operator"="NMBS/SNCB"](area.belgie); );';
  const response2 = await (await fetchRetryOverpass(q2)).json();
  const geojson2 = osmtogeojson(response2, { flatProperties: true });

  // Strip non-essential data
  for (let i = 0; i < geojson2.features.length; i++) {
    const gfp = geojson2.features[i].properties;
    if (!gfp["name"]) continue;

    var new_properties = {};
    if (gfp["name"]) new_properties["name"] = gfp["name"];
    if (gfp["name:nl"]) new_properties["name:nl"] = gfp["name:nl"];
    if (gfp["name:fr"]) new_properties["name:fr"] = gfp["name:fr"];
    new_properties["railway:ref"] = gfp["railway:ref"] ? gfp["railway:ref"] : "-"; // Always add "railway:ref" to identify stations

    geojson2.features[i].properties = new_properties;

    // Add stripped station feature to location features
    geojson.features.push(geojson2.features[i]);
  }

  // Cache fetched data in IndexedDB
  if (geojson && geojson.features.length > 0) {
    datasetsDB.addJob({
      type: EJobType.UpdateDataset,
      params: {
        name: LOCATION_NAME_DATASET_NAME,
        validTimeHours: LOCATION_NAME_CACHE_TIME,
        value: geojson,
      },
    });
  }

  return geojson;
}

async function getPopulationDensity() {
  const data = { type: "FeatureCollection", features: [] };

  var res;
  var offset = 0;
  do {
    res = await (await fetchRetry(POPULATION_DENSITY_URL + "&resultOffset=" + offset)).json();
    if (res?.features.length) {
      offset += res.features.length;
      data.features = data.features.concat(res.features);
    }
  } while (res?.properties?.exceededTransferLimit);

  // Cache fetched data in IndexedDB
  if (data && data.features.length > 0) {
    datasetsDB.addJob({
      type: EJobType.UpdateDataset,
      params: {
        name: POPULATION_DENSITY_DATASET_NAME,
        validTimeHours: POPULATION_DENSITY_CACHE_TIME,
        value: data,
      },
    });
  }

  return data;
}


/**
 * Get NOTAM warnings.
 * 
 * @param {NotamsResponse} value
 */
function processNotams(value) {
  console.log("Successfully got NOTAMS");
  /* console.debug(value); */

  // Remove all newline and tab characters from the NOTAM messages
  value.features.forEach(notam => {
    notam.attributes.notamText = notam.attributes.notamText
      .replaceAll("\n", " ")
      .replaceAll("\r", " ")
      .replaceAll("\t", " ")
      .replaceAll("  ", " ");
  });

  notamProcessor.notams = value;
  parseNotams();
  styleOverlayCheckboxes();
}

/**
 * Create items for No-Fly zones.
 * 
 * @param {FeatureCollection} value
 */
function processGeozones(value) {
  console.log("Successfully got no-fly zones");
  /* console.debug(value); */

  geozoneLayer.addData(value);
  styleOverlayCheckboxes();

  notamProcessor.geozones = value;
  parseNotams();
  styleOverlayCheckboxes();
}

/**
 * Create items for Railway lines.
 * 
 * @param {FeatureCollection} value
 */
function processRailways(value) {
  console.log("Successfully got railways");
  /* console.debug(value); */

  railwayLayer.addData(value);
  styleOverlayCheckboxes();
}

/**
 * Create items for High-voltage lines.
 * 
 * @param {FeatureCollection} value
 */
function processHighVoltageLines(value) {
  console.log("Successfully got high-voltage lines");
  /* console.debug(value); */

  highVoltageLineLayer.addData(value);
  styleOverlayCheckboxes();
}

/**
 * Create items for Cell towers.
 * 
 * @param {FeatureCollection} value
 */
function processCellTowers(value) {
  console.log("Successfully got cell towers");
  /* console.debug(value); */

  cellTowerLayer.addData(value);
  styleOverlayCheckboxes();
}

/**
 * Create items for Wind turbines.
 * 
 * @param {FeatureCollection} value
 */
function processWindTurbines(value) {
  console.log("Successfully got wind turbines");
  /* console.debug(value); */

  windTurbineLayer.addData(value);
  styleOverlayCheckboxes();
}

/**
 * Create items for Obstacles.
 * 
 * @param {FeatureCollection} value
 */
function processObstacles(value) {
  console.log("Successfully got obstacles");
  /* console.debug(value); */

  obstacleLayer.addData(value);
  styleOverlayCheckboxes();
}

/**
 * Get locations.
 * 
 * @param {FeatureCollection} value
 */
function processLocationNames(value) {
  console.log("Successfully got location names");
  /* console.debug(value); */

  const locationSearchBar = new LocationSearchBar(map, {
    location_search_bar_name: "location-search-bar",
    location_search_clear_name: "location-search-clear",
    location_search_results_name: "location-search-results",
  });
  locationSearchBar.setLocationNames(value);
}

/**
 * Create items for Population density.
 * 
 * @param {FeatureCollection} value
 */
function processPopulationDensity(value) {
  console.log("Successfully got population density");
  /* console.debug(value); */

  populationDensityLayer.addData(value);
  styleOverlayCheckboxes();
}


/**
 * Get Notam messages from cache or from online
 */
function loadNotams() {
  datasetsDB.addJob({
    type: EJobType.GetDataset,
    params: {
      name: NOTAM_DATASET_NAME,
    },
    callback: (/** @type {Dataset} */ result) => {
      // Check if the cache is still valid
      if (result && result.validUntil > Date.now()) {
        processNotams(result.value);
      } else {
        getNotams().then(
          (value) => processNotams(value),
          (error) => console.error("Error getting NOTAMS:", error),
        );
      }
    },
  });
}

/**
 * Get Geozones from cache or from online
 */
function loadGeozones() {
  datasetsDB.addJob({
    type: EJobType.GetDataset,
    params: {
      name: GEOZONE_DATASET_NAME,
    },
    callback: (/** @type {Dataset} */ result) => {
      // Check if the cache is still valid
      if (result && result.validUntil > Date.now()) {
        processGeozones(result.value);
      } else {
        getGeozones().then(
          (value) => processGeozones(value),
          (error) => console.error("Error getting no-fly zones:", error),
        );
      }
    },
  });
}

/**
 * Get Railways from cache or from online
 */
function loadRailways() {
  datasetsDB.addJob({
    type: EJobType.GetDataset,
    params: {
      name: RAILWAY_DATASET_NAME,
    },
    callback: (/** @type {Dataset} */ result) => {
      // Check if the cache is still valid
      if (result && result.validUntil > Date.now()) {
        processRailways(result.value);
      } else {
        getRailways().then(
          (value) => processRailways(value),
          (error) => console.error("Error getting railways:", error),
        );
      }
    },
  });
}

/**
 * Get High-voltage lines from cache or from online
 */
function loadHighVoltageLines() {
  datasetsDB.addJob({
    type: EJobType.GetDataset,
    params: {
      name: HIGH_VOLTAGE_LINE_DATASET_NAME,
    },
    callback: (/** @type {Dataset} */ result) => {
      // Check if the cache is still valid
      if (result && result.validUntil > Date.now()) {
        processHighVoltageLines(result.value);
      } else {
        getHighVoltageLines().then(
          (value) => processHighVoltageLines(value),
          (error) => console.error("Error getting high-voltage lines:", error),
        );
      }
    },
  });
}

/**
 * Get Cell towers from cache or from online
 */
function loadCellTowers() {
  datasetsDB.addJob({
    type: EJobType.GetDataset,
    params: {
      name: CELL_TOWER_DATASET_NAME,
    },
    callback: (/** @type {Dataset} */ result) => {
      // Check if the cache is still valid
      if (result && result.validUntil > Date.now()) {
        processCellTowers(result.value);
      } else {
        getCellTowers().then(
          (value) => processCellTowers(value),
          (error) => console.error("Error getting cell towers:", error),
        );
      }
    },
  });
}

/**
 * Get Wind turbines from cache or from online
 */
function loadWindTurbines() {
  datasetsDB.addJob({
    type: EJobType.GetDataset,
    params: {
      name: WIND_TURBINE_DATASET_NAME,
    },
    callback: (/** @type {Dataset} */ result) => {
      // Check if the cache is still valid
      if (result && result.validUntil > Date.now()) {
        processWindTurbines(result.value);
      } else {
        getWindTurbines().then(
          (value) => processWindTurbines(value),
          (error) => console.error("Error getting wind turbines:", error),
        );
      }
    },
  });
}

/**
 * Get Obstacles from cache or from online
 */
function loadObstacles() {
  datasetsDB.addJob({
    type: EJobType.GetDataset,
    params: {
      name: OBSTACLES_DATASET_NAME,
    },
    callback: (/** @type {Dataset} */ result) => {
      // Check if the cache is still valid
      if (result && result.validUntil > Date.now()) {
        processObstacles(result.value);
      } else {
        getObstacles().then(
          (value) => processObstacles(value),
          (error) => console.error("Error getting obstacles:", error),
        );
      }
    },
  });
}

/**
 * Get Location names from cache or from online
 */
function loadLocationNames() {
  datasetsDB.addJob({
    type: EJobType.GetDataset,
    params: {
      name: LOCATION_NAME_DATASET_NAME,
    },
    callback: (/** @type {Dataset} */ result) => {
      // Check if the cache is still valid
      if (result && result.validUntil > Date.now()) {
        processLocationNames(result.value);
      } else {
        getLocationNames().then(
          (value) => processLocationNames(value),
          (error) => console.error("Error getting location names:", error),
        );
      }
    },
  });
}

/**
 * Get Population density from cache or from online
 */
function loadPopulationDensity() {
  datasetsDB.addJob({
    type: EJobType.GetDataset,
    params: {
      name: POPULATION_DENSITY_DATASET_NAME,
    },
    callback: (/** @type {Dataset} */ result) => {
      // Check if the cache is still valid
      if (result && result.validUntil > Date.now()) {
        processPopulationDensity(result.value);
      } else {
        getPopulationDensity().then(
          (value) => processPopulationDensity(value),
          (error) => console.error("Error getting population density:", error),
        );
      }
    },
  });
}

// loadNotams(); // FIXME: api moved, no longer accessible
// loadGeozones(); // FIXME: api moved, no longer accessible
loadLocationNames();
loadPopulationDensity();
loadRailways();
loadHighVoltageLines();
loadCellTowers();
loadWindTurbines();
loadObstacles();

/**
 * Download all IndexedDB datasets into a JSON file
 */
function downloadIndexedDB() {
  datasetsDB.addJob({
    type: EJobType.GetAllDatasets,
    callback: (result) => {
      console.log("Exported all datasets");
      var indexedDB = JSON.stringify(result);

      var file = new Blob([indexedDB], { type: "application/json" });

      var date = new Date();
      var a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download = "IndexedDB_" + date.getFullYear() + date.getMonth() + date.getDay() + ".json";
      a.click();
      URL.revokeObjectURL(a.href);
    },
  });
}

/**
 * Process manually uploaded IndexedDB.json file
 * @param {String} fileContent 
 */
function uploadIndexedDB(fileContent) {
  const datasets = JSON.parse(fileContent);
  datasets.forEach((/** @type {Dataset} */ dataset) => {
    if (dataset.validUntil > Date.now()) {
      datasetsDB.addJob({
        type: EJobType.UpdateDataset,
        params: {
          name: dataset.name,
          validTimeHours: (dataset.validUntil - Date.now()) / (1000 * 60 * 60),
          value: dataset.value,
        },
      });
    }
  });
  console.log("Manually uploaded datasets");
}
