import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
} from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import { NavLink, useNavigate } from "react-router-dom";

import AdminWorkspaceNavigation from "../components/AdminWorkspaceNavigation";
import AdminLoadingSkeleton from "../components/AdminLoadingSkeleton";
import { useAuth } from "../context/Authcontext";
import { logout } from "../services/authService";
import { auth, db } from "../services/firebase";
import {
  createMenuWriteService,
  MenuWriteConflictError,
} from "../services/menuWriteService";
import "../styles/AdminMenu.css";
import "../styles/AdminSidebar.css";

const menuWriteService = createMenuWriteService(db);
const drinkSizes = ["8oz", "12oz", "16oz"];
const MAX_MENU_IMAGE_FILE_SIZE = 5 * 1024 * 1024;
const MAX_MENU_IMAGE_DATA_URL_LENGTH = 850000;
const DEFAULT_IMAGE_POSITION = Object.freeze({ x: 50, y: 50 });
const ALLOWED_MENU_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);
const isSizeVariantCategory = (value) => (
  ["soda", "milktea"].includes(
    String(value || "").trim().toLowerCase().replace(/\s+/g, ""),
  )
);

const findInvalidFormControl = (form) =>
  Array.from(form.elements).find((control) => {
    if (!control.willValidate || !control.validity) return false;

    const validity = control.validity;
    return (
      validity.valueMissing
      || validity.typeMismatch
      || validity.rangeUnderflow
      || validity.rangeOverflow
      || validity.badInput
      || validity.patternMismatch
      || validity.tooLong
      || validity.tooShort
      || validity.customError
    );
  });

const formatPrice = (price) =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
  }).format(Number(price) || 0);

const formatFileSize = (size) => (
  size >= 1024 * 1024
    ? `${(size / (1024 * 1024)).toFixed(2)} MB`
    : `${Math.max(1, Math.round(size / 1024))} KB`
);

const clampImagePositionValue = (value) => (
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(100, value))
    : 50
);

const normalizeImagePosition = (position) => ({
  x: clampImagePositionValue(position?.x),
  y: clampImagePositionValue(position?.y),
});

const compressMenuImage = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();

  reader.onerror = () => reject(
    reader.error || new Error("Unable to read the selected image."),
  );
  reader.onload = () => {
    if (typeof reader.result !== "string") {
      reject(new Error("Unable to read the selected image."));
      return;
    }

    const image = new Image();
    image.onerror = () => reject(new Error("The selected file is not a readable image."));
    image.onload = () => {
      try {
        if (!image.naturalWidth || !image.naturalHeight) {
          throw new Error("The selected file is not a readable image.");
        }

        const scale = Math.min(
          1,
          800 / image.naturalWidth,
          800 / image.naturalHeight,
        );
        let width = Math.max(1, Math.round(image.naturalWidth * scale));
        let height = Math.max(1, Math.round(image.naturalHeight * scale));

        for (let attempt = 0; attempt < 6; attempt += 1) {
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const context = canvas.getContext("2d");
          if (!context) {
            throw new Error("Image processing is unavailable in this browser.");
          }

          context.fillStyle = "#fff";
          context.fillRect(0, 0, width, height);
          context.drawImage(image, 0, 0, width, height);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
          if (dataUrl.length <= MAX_MENU_IMAGE_DATA_URL_LENGTH) {
            resolve(dataUrl);
            return;
          }

          width = Math.max(1, Math.floor(width * 0.8));
          height = Math.max(1, Math.floor(height * 0.8));
        }

        reject(new Error("The optimized image is too large to save. Please choose another photo."));
      } catch (processingError) {
        reject(processingError);
      }
    };
    image.src = reader.result;
  };
  reader.readAsDataURL(file);
});

const MenuCardImage = memo(({ item, imageFitMode, onPreview }) => {
  const [imageFailed, setImageFailed] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);
  const imageUrl = typeof item.imageUrl === "string" ? item.imageUrl.trim() : "";
  const imagePosition = normalizeImagePosition(item.imagePosition);

  return (
    <button
      type="button"
      className={`menu-card-image${imageUrl && !imageFailed && !imageLoaded ? " image-loading" : ""}`}
      disabled={!imageUrl || imageFailed}
      aria-label={`View full photo of ${item.name || "menu item"}`}
      aria-haspopup="dialog"
      onClick={() => onPreview({ ...item, imageUrl })}
    >
      {imageUrl && !imageFailed ? (
        <img
          className={imageFitMode === "cover" ? "fill-frame" : "fit-full-photo"}
          src={imageUrl}
          alt=""
          width="800"
          height="600"
          loading="lazy"
          decoding="async"
          style={imageFitMode === "cover" ? {
            objectPosition: `${imagePosition.x}% ${imagePosition.y}%`,
          } : undefined}
          onLoad={() => setImageLoaded(true)}
          onError={() => setImageFailed(true)}
        />
      ) : (
        <span className="menu-card-image-fallback">
          <span aria-hidden="true">☕</span>
          <small>{imageUrl ? "Image unavailable" : "No image added"}</small>
        </span>
      )}

      <span className="menu-card-badges">
        {item.featured && <span className="featured-badge">Featured</span>}
        {item.popular && <span className="popular-badge">Popular</span>}
      </span>
      {imageUrl && !imageFailed && (
        <span className="menu-card-preview-pill" aria-hidden="true">
          View full photo
        </span>
      )}
    </button>
  );
});

function AdminMenu() {
  const navigate = useNavigate();
  const { role } = useAuth();

  const [menuItems, setMenuItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [updatingItemIds, setUpdatingItemIds] = useState(() => new Set());
  const [feedback, setFeedback] = useState(null);
  const [migrationState, setMigrationState] = useState(null);
  const [migrationStatusError, setMigrationStatusError] = useState(false);
  const [migrationOperatorEnabled, setMigrationOperatorEnabled] = useState(false);

  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [sizePrices, setSizePrices] = useState({
    "8oz": "",
    "12oz": "",
    "16oz": "",
  });
  const [imageUrl, setImageUrl] = useState("");
  const [imagePosition, setImagePosition] = useState(DEFAULT_IMAGE_POSITION);
  const [isAdjustingImagePosition, setIsAdjustingImagePosition] = useState(false);
  const [selectedImageFile, setSelectedImageFile] = useState(null);
  const [localImagePreviewUrl, setLocalImagePreviewUrl] = useState("");
  const [imageProcessing, setImageProcessing] = useState(false);
  const [imageError, setImageError] = useState("");
  const [imagePreviewFailed, setImagePreviewFailed] = useState(false);
  const [featured, setFeatured] = useState(false);
  const [popular, setPopular] = useState(false);
  const [available, setAvailable] = useState(true);

  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [selectedAvailability, setSelectedAvailability] = useState("all");
  const [imageFitMode, setImageFitMode] = useState("contain");
  const [previewItem, setPreviewItem] = useState(null);
  const [previewImageFailed, setPreviewImageFailed] = useState(false);
  const imagePreviewDialogRef = useRef(null);
  const imageFileInputRef = useRef(null);
  const imagePositionPreviewRef = useRef(null);
  const localImagePreviewUrlRef = useRef("");
  const imageProcessingGenerationRef = useRef(0);
  const menuWritesLocked = migrationStatusError
    || (
      migrationState !== "ready"
      && !(migrationState === "migrating" && migrationOperatorEnabled)
    );

  useEffect(() => {
    const dialog = imagePreviewDialogRef.current;
    if (!dialog) return;

    if (previewItem && !dialog.open) {
      dialog.showModal();
    } else if (!previewItem && dialog.open) {
      dialog.close();
    }
  }, [previewItem]);

  useEffect(() => () => {
    imageProcessingGenerationRef.current += 1;
    if (localImagePreviewUrlRef.current) {
      URL.revokeObjectURL(localImagePreviewUrlRef.current);
    }
  }, []);

  const loadMenuItems = useCallback(async () => {
    try {
      setLoadError("");

      const snapshot = await getDocs(
        collection(db, "menuItems")
      );

      const items = snapshot.docs.map((menuDoc) => {
        const item = menuDoc.data();
        return {
          id: menuDoc.id,
          ...item,
          imagePosition: normalizeImagePosition(item.imagePosition),
        };
      });

      setMenuItems(items);
    } catch (error) {
      console.error("Error loading menu:", error);
      setLoadError(
        "Unable to load menu items. Please try again."
      );
    }
  }, []);

  useEffect(() => {
    let unsubscribeMigration = null;
    let unsubscribeMigrationOperator = null;
    const unsubscribe = onAuthStateChanged(
      auth,
      async (currentUser) => {
        if (!currentUser) {
          unsubscribeMigration?.();
          unsubscribeMigration = null;
          unsubscribeMigrationOperator?.();
          unsubscribeMigrationOperator = null;
          setMigrationState(null);
          setMigrationOperatorEnabled(false);
          navigate("/login");
          return;
        }

        unsubscribeMigration?.();
        unsubscribeMigrationOperator?.();
        setMigrationState(null);
        setMigrationStatusError(false);
        setMigrationOperatorEnabled(false);
        unsubscribeMigration = onSnapshot(
          doc(db, "menuControl/migration"),
          (snapshot) => {
            setMigrationState(
              snapshot.exists() ? snapshot.data().state : null,
            );
            setMigrationStatusError(false);
          },
          (error) => {
            console.error("Error loading menu migration state:", error);
            setMigrationState(null);
            setMigrationStatusError(true);
          },
        );
        unsubscribeMigrationOperator = onSnapshot(
          doc(db, "migrationOperators", currentUser.uid),
          (snapshot) => {
            setMigrationOperatorEnabled(
              snapshot.exists() && snapshot.data().enabled === true,
            );
          },
          (error) => {
            console.error("Error loading migration operator grant:", error);
            setMigrationOperatorEnabled(false);
          },
        );

        try {
          await loadMenuItems();
        } finally {
          setLoading(false);
        }
      }
    );

    return () => {
      unsubscribe();
      unsubscribeMigration?.();
      unsubscribeMigrationOperator?.();
    };
  }, [loadMenuItems, navigate]);

  const categories = useMemo(() => {
    const uniqueCategories = [
      ...new Set(
        menuItems
          .map((item) => item.category?.trim())
          .filter(Boolean)
      ),
    ];

    return ["All", ...uniqueCategories];
  }, [menuItems]);

  const categoryOptions = useMemo(() => {
    const options = categories.filter((itemCategory) => itemCategory !== "All");
    if (category && !options.includes(category)) {
      options.push(category);
    }
    return options;
  }, [categories, category]);

  const categoryCounts = useMemo(() => {
    const counts = new Map();
    menuItems.forEach((item) => {
      const normalizedCategory = item.category?.trim().toLowerCase();
      if (normalizedCategory) {
        counts.set(
          normalizedCategory,
          (counts.get(normalizedCategory) || 0) + 1,
        );
      }
    });
    return counts;
  }, [menuItems]);

  const visibleItems = useMemo(() => {
    const normalizedSearch = searchTerm.toLowerCase().trim();

    return menuItems.filter((item) => {
      const itemCategory = item.category?.toLowerCase() || "";

      const matchesCategory =
        selectedCategory === "All" ||
        itemCategory === selectedCategory.toLowerCase();

      const searchableText = `
        ${item.name || ""}
        ${item.category || ""}
        ${item.description || ""}
      `.toLowerCase();

      const matchesSearch =
        normalizedSearch === "" ||
        searchableText.includes(normalizedSearch);

      const isAvailable = item.available !== false;
      const matchesAvailability =
        selectedAvailability === "all" ||
        (selectedAvailability === "available" && isAvailable) ||
        (selectedAvailability === "unavailable" && !isAvailable) ||
        (selectedAvailability === "featured" && item.featured === true);

      return matchesCategory && matchesSearch && matchesAvailability;
    });
  }, [menuItems, searchTerm, selectedCategory, selectedAvailability]);

  const availableCount = menuItems.filter(
    (item) => item.available !== false,
  ).length;
  const unavailableCount = menuItems.length - availableCount;
  const featuredCount = menuItems.filter(
    (item) => item.featured === true,
  ).length;

  const selectStatFilter = (availability) => {
    setSelectedCategory("All");
    setSelectedAvailability(availability);
  };

  const getWriteErrorMessage = (error, action) => {
    if (error instanceof MenuWriteConflictError) {
      return `${error.message} The menu will be refreshed.`;
    }
    if (error?.code === "permission-denied") {
      const firestoreDetail = error.message
        ? ` Firestore detail: ${error.message}`
        : "";
      return `Firestore rejected the paired menu and price-book update while trying to ${action}. Confirm that your account has the admin role, the menu migration state allows writes, and the price-book entry is synchronized.${firestoreDetail}`;
    }
    return `Unable to ${action}. ${error?.message || "Please try again."}`;
  };

  const migrationLockMessage = migrationStatusError
    ? "Menu editing is paused because the migration status could not be verified. Reload the page or contact the project owner."
    : migrationState === "migrating"
      ? "Menu editing is paused while the menu migration is in progress."
      : migrationState === "finalizing"
        ? "Menu editing is locked while the migration is being finalized."
        : "Menu editing is paused because the migration status is unavailable or not ready.";

  const clearLocalImagePreview = () => {
    imageProcessingGenerationRef.current += 1;
    if (localImagePreviewUrlRef.current) {
      URL.revokeObjectURL(localImagePreviewUrlRef.current);
      localImagePreviewUrlRef.current = "";
    }
    if (imageFileInputRef.current) {
      imageFileInputRef.current.value = "";
    }
    setLocalImagePreviewUrl("");
    setSelectedImageFile(null);
    setImageProcessing(false);
    setImagePreviewFailed(false);
    setIsAdjustingImagePosition(false);
  };

  const handleImageFileChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!ALLOWED_MENU_IMAGE_TYPES.has(file.type)) {
      setImageError("Choose a PNG, JPEG, or WebP image file.");
      return;
    }
    if (file.size > MAX_MENU_IMAGE_FILE_SIZE) {
      setImageError("Image files must be 5 MB or smaller.");
      return;
    }

    clearLocalImagePreview();
    const generation = imageProcessingGenerationRef.current;
    setImageUrl("");
    setImageError("");
    setImagePreviewFailed(false);
    setImagePosition(DEFAULT_IMAGE_POSITION);
    let previewUrl;
    try {
      previewUrl = URL.createObjectURL(file);
    } catch (previewError) {
      console.error("Error previewing menu image:", previewError);
      setImageError("Unable to preview this image. Please try another file.");
      return;
    }

    localImagePreviewUrlRef.current = previewUrl;
    setLocalImagePreviewUrl(previewUrl);
    setSelectedImageFile(file);
    setImageProcessing(true);

    try {
      const compressedImageUrl = await compressMenuImage(file);
      if (generation !== imageProcessingGenerationRef.current) return;
      setImageUrl(compressedImageUrl);
    } catch (processingError) {
      if (generation !== imageProcessingGenerationRef.current) return;
      console.error("Error optimizing menu image:", processingError);
      setImageError(
        processingError instanceof Error
          ? processingError.message
          : "Unable to process this image. Please try another file.",
      );
    } finally {
      if (generation === imageProcessingGenerationRef.current) {
        setImageProcessing(false);
      }
    }
  };

  const handleImageUrlChange = (nextImageUrl) => {
    clearLocalImagePreview();
    setImageUrl(nextImageUrl);
    setImageError("");
    setImagePosition(DEFAULT_IMAGE_POSITION);
  };

  const handleRemoveImage = () => {
    clearLocalImagePreview();
    setImageUrl("");
    setImageError("");
    setImagePosition(DEFAULT_IMAGE_POSITION);
  };

  const updateImagePositionFromPointer = (event) => {
    const preview = imagePositionPreviewRef.current;
    const bounds = preview?.getBoundingClientRect();
    if (!bounds?.width || !bounds.height) return;

    const clampAndRound = (value) => (
      Math.round(Math.max(0, Math.min(100, value)) * 10) / 10
    );
    setImagePosition({
      x: clampAndRound(((event.clientX - bounds.left) / bounds.width) * 100),
      y: clampAndRound(((event.clientY - bounds.top) / bounds.height) * 100),
    });
  };

  const handleImagePositionPointerDown = (event) => {
    if (!imagePreviewSource || imagePreviewFailed || event.button > 0) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    setIsAdjustingImagePosition(true);
    updateImagePositionFromPointer(event);
  };

  const handleImagePositionPointerMove = (event) => {
    if (isAdjustingImagePosition) {
      updateImagePositionFromPointer(event);
    }
  };

  const handleImagePositionPointerEnd = () => {
    setIsAdjustingImagePosition(false);
  };

  const handleImagePositionKeyDown = (event) => {
    const step = event.shiftKey ? 10 : 1;
    const deltas = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    };
    const delta = deltas[event.key];
    if (!delta) return;

    event.preventDefault();
    setImagePosition((current) => normalizeImagePosition({
      x: current.x + delta.x,
      y: current.y + delta.y,
    }));
  };

  const resetForm = () => {
    clearLocalImagePreview();
    setName("");
    setCategory("");
    setDescription("");
    setPrice("");
    setSizePrices({ "8oz": "", "12oz": "", "16oz": "" });
    setImageUrl("");
    setImagePosition(DEFAULT_IMAGE_POSITION);
    setIsAdjustingImagePosition(false);
    setImageError("");
    setFeatured(false);
    setPopular(false);
    setAvailable(true);
    setEditingId(null);
    setShowForm(false);
    setFeedback(null);
  };

  const openAddForm = () => {
    if (menuWritesLocked) return;

    clearLocalImagePreview();
    setEditingId(null);
    setName("");
    setCategory("");
    setDescription("");
    setPrice("");
    setSizePrices({ "8oz": "", "12oz": "", "16oz": "" });
    setImageUrl("");
    setImagePosition(DEFAULT_IMAGE_POSITION);
    setIsAdjustingImagePosition(false);
    setImageError("");
    setFeatured(false);
    setPopular(false);
    setAvailable(true);
    setShowForm(true);

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  };

  const handleSubmitMenuItem = async (event) => {
    event.preventDefault();
    if (menuWritesLocked || imageProcessing || imageError) return;

    const invalidControl = findInvalidFormControl(event.currentTarget);
    if (invalidControl) {
      invalidControl.reportValidity();
      return;
    }

    if (
      !name.trim() ||
      !category.trim() ||
      !description.trim()
    ) {
      setFeedback({ type: "error", message: "Please complete all required fields." });
      return;
    }

    const hasSizeVariants = isSizeVariantCategory(category);
    let numericPrice;
    let numericSizes;

    if (hasSizeVariants) {
      const invalidSizePrice = drinkSizes.some((size) => {
        const sizePrice = Number(sizePrices[size]);
        return (
          sizePrices[size] === ""
          || !Number.isFinite(sizePrice)
          || sizePrice < 0
          || sizePrice > 1000000
        );
      });

      if (invalidSizePrice) {
        setFeedback({
          type: "error",
          message: "Enter a valid price for each drink size.",
        });
        return;
      }

      numericSizes = Object.fromEntries(
        drinkSizes.map((size) => [size, Number(sizePrices[size])]),
      );
      numericPrice = numericSizes["8oz"];
    } else {
      if (!price) {
        setFeedback({
          type: "error",
          message: "Please complete all required fields.",
        });
        return;
      }

      numericPrice = Number(price);
      if (
        !Number.isFinite(numericPrice)
        || numericPrice < 0
        || numericPrice > 1000000
      ) {
        setFeedback({ type: "error", message: "Please enter a valid price." });
        return;
      }
    }

    const currentItemPosition = normalizeImagePosition(
      menuItems.find((item) => item.id === editingId)?.imagePosition,
    );
    const imagePositionChanged = Boolean(imageUrl.trim()) && (
      imagePosition.x !== currentItemPosition.x
      || imagePosition.y !== currentItemPosition.y
    );

    try {
      setSaving(true);
      setFeedback(null);

      const itemData = {
        name: name.trim(),
        category: category.trim(),
        description: description.trim(),
        price: numericPrice,
        ...(hasSizeVariants ? { sizes: numericSizes } : {}),
        imageUrl: imageUrl.trim(),
        imagePosition: normalizeImagePosition(imagePosition),
        featured,
        popular,
        available,
      };

      if (editingId) {
        const displayedItem = menuItems.find((item) => item.id === editingId);
        await menuWriteService.updateMenuItem(editingId, itemData, {
          expectedMenuRevision: displayedItem?.menuRevision,
        });
      } else {
        await menuWriteService.createMenuItem(itemData);
      }

      if (imagePositionChanged) {
        setImageFitMode("cover");
      }
      resetForm();
      setFeedback({
        type: "success",
        message: `${editingId
          ? "Menu item updated successfully."
          : "Menu item added successfully."}${imagePositionChanged
          ? " Fill Frame preview is on to show the saved crop."
          : ""}`,
      });
      await loadMenuItems();
    } catch (error) {
      console.error("Error saving menu item:", error);
      setFeedback({
        type: "error",
        message: getWriteErrorMessage(error, "save the menu item"),
      });
      if (error instanceof MenuWriteConflictError) await loadMenuItems();
    } finally {
      setSaving(false);
    }
  };

  const handleEditMenuItem = (item) => {
    if (menuWritesLocked) return;

    clearLocalImagePreview();
    setEditingId(item.id);
    setName(item.name || "");
    setCategory(item.category || "");
    setDescription(item.description || "");
    setPrice(
      item.price !== undefined
        ? String(item.price)
        : ""
    );
    setSizePrices(Object.fromEntries(
      drinkSizes.map((size) => [
        size,
        item.sizes?.[size] !== undefined
          ? String(item.sizes[size])
          : size === "8oz" && item.price !== undefined
            ? String(item.price)
            : "",
      ]),
    ));
    setImageUrl(item.imageUrl || "");
    setImagePosition(normalizeImagePosition(item.imagePosition));
    setIsAdjustingImagePosition(false);
    setImageError("");
    setFeatured(Boolean(item.featured));
    setPopular(Boolean(item.popular));
    setAvailable(item.available !== false);
    setShowForm(true);

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  };

  const handleDeleteMenuItem = async (id, itemName) => {
    if (menuWritesLocked) return;

    const confirmed = window.confirm(
      `Are you sure you want to delete "${itemName}"?`
    );

    if (!confirmed) {
      return;
    }

    try {
      setDeletingId(id);
      setFeedback(null);
      const displayedItem = menuItems.find((item) => item.id === id);
      await menuWriteService.deleteMenuItem(id, {
        expectedMenuRevision: displayedItem?.menuRevision,
      });
      setFeedback({ type: "success", message: "Menu item deleted successfully." });
      await loadMenuItems();
    } catch (error) {
      console.error("Error deleting menu item:", error);
      setFeedback({
        type: "error",
        message: getWriteErrorMessage(error, "delete the menu item"),
      });
      if (error instanceof MenuWriteConflictError) await loadMenuItems();
    } finally {
      setDeletingId(null);
    }
  };

  const handleToggleMenuItem = async (item, field) => {
    if (
      menuWritesLocked
      || updatingItemIds.has(item.id)
      || deletingId === item.id
    ) return;

    setUpdatingItemIds((current) => new Set(current).add(item.id));
    setFeedback(null);
    try {
      const nextValue = !(field === "available"
        ? item.available !== false
        : item.featured === true);
      const options = { expectedMenuRevision: item.menuRevision };
      if (field === "available") {
        await menuWriteService.setMenuItemAvailability(item.id, nextValue, options);
      } else {
        await menuWriteService.setMenuItemFeatured(item.id, nextValue, options);
      }

      setFeedback({
        type: "success",
        message: `${item.name || "Menu item"} is now ${field === "available"
          ? nextValue ? "available" : "unavailable"
          : nextValue ? "featured" : "not featured"}.`,
      });
      await loadMenuItems();
    } catch (error) {
      console.error(`Error updating menu item ${field}:`, error);
      setFeedback({
        type: "error",
        message: getWriteErrorMessage(error, "update the menu item"),
      });
      await loadMenuItems();
    } finally {
      setUpdatingItemIds((current) => {
        const next = new Set(current);
        next.delete(item.id);
        return next;
      });
    }
  };

  const handleImagePreview = useCallback((item) => {
    setPreviewImageFailed(false);
    setPreviewItem(item);
  }, []);

  const imagePreviewSource = localImagePreviewUrl
    || (typeof imageUrl === "string" ? imageUrl.trim() : "");
  const imageUrlFieldValue = selectedImageFile
    || (typeof imageUrl === "string" && imageUrl.startsWith("data:image/"))
    ? ""
    : imageUrl;

  const handleLogout = async () => {
    if (loggingOut) return;

    try {
      setLoggingOut(true);
      await logout();
      navigate("/login");
    } catch (error) {
      console.error("Logout error:", error);
      alert("Unable to log out. Please try again.");
      setLoggingOut(false);
    }
  };

  return (
    <main className="admin-menu-page">
      {mobileNavigationOpen && (
        <button
          type="button"
          className="admin-menu-backdrop"
          aria-label="Close navigation menu"
          onClick={() => setMobileNavigationOpen(false)}
        />
      )}

      <aside
        className={`admin-menu-sidebar ${
          mobileNavigationOpen ? "is-open" : ""
        }`}
        aria-label="Admin navigation"
      >
        <NavLink
          to="/admin/menu"
          className="admin-menu-brand"
          onClick={() => setMobileNavigationOpen(false)}
        >
          <span className="admin-menu-brand-mark" aria-hidden="true">C</span>
          <span>
            <strong>Cactus Café</strong>
            <small>
              {role === "admin" ? "ADMIN WORKSPACE" : "STAFF WORKSPACE"}
            </small>
          </span>
        </NavLink>

        <div className="admin-menu-sidebar-label">WORKSPACE</div>
        <nav className="admin-menu-nav">
          <AdminWorkspaceNavigation
            classPrefix="admin-menu"
            onNavigate={() => setMobileNavigationOpen(false)}
          />
        </nav>

        <div className="admin-menu-sidebar-footer">
          <div className="admin-menu-sidebar-note">
            <span aria-hidden="true">✦</span>
            <p>Thoughtful menus make memorable visits.</p>
          </div>
          <button
            type="button"
            className="admin-menu-logout"
            onClick={handleLogout}
            disabled={loggingOut}
          >
            <span className="admin-menu-nav-icon" aria-hidden="true">↪</span>
            <span>{loggingOut ? "Signing out..." : "Log out"}</span>
          </button>
        </div>
      </aside>

      <div className="admin-menu-main">
        <div className="admin-menu-container">
        <header className="admin-menu-header">
          <button
            type="button"
            className="admin-menu-mobile-toggle"
            aria-label="Open navigation menu"
            aria-expanded={mobileNavigationOpen}
            onClick={() => setMobileNavigationOpen(true)}
          >
            <span />
            <span />
            <span />
          </button>
          <div className="admin-menu-heading">
            <p className="admin-menu-eyebrow">CAFE CATALOG</p>
            <h1>Menu Management</h1>
            <p>Manage your products, categories, and availability.</p>
          </div>
          <div className="admin-menu-profile">
            <span className="admin-menu-profile-avatar" aria-hidden="true">
              {(auth.currentUser?.displayName || "A").slice(0, 1).toUpperCase()}
            </span>
            <span className="admin-menu-profile-copy">
              <strong>{auth.currentUser?.displayName || "Cafe Admin"}</strong>
              <small>Staff</small>
            </span>
          </div>
        </header>

        {loading ? (
          <AdminLoadingSkeleton label="Loading menu" stats={5} rows={5} />
        ) : (
          <>
        {menuWritesLocked && (
          <div
            className="admin-menu-migration-notice"
            role={migrationStatusError ? "alert" : "status"}
          >
            {migrationLockMessage}
          </div>
        )}

        <section className="menu-overview">
          <button
            type="button"
            className={`menu-overview-stat menu-overview-stat-button ${
              selectedCategory === "All" && selectedAvailability === "all"
                ? "is-active"
                : ""
            }`}
            aria-pressed={selectedCategory === "All" && selectedAvailability === "all"}
            onClick={() => selectStatFilter("all")}
          >
            <span className="menu-stat-icon products-icon" aria-hidden="true">▦</span>
            <span className="menu-stat-copy">
              <span>Total Items</span>
              <strong>{menuItems.length}</strong>
            </span>
          </button>

          <button
            type="button"
            className={`menu-overview-stat menu-overview-stat-button ${
              selectedCategory === "All" && selectedAvailability === "available"
                ? "is-active"
                : ""
            }`}
            aria-pressed={selectedCategory === "All" && selectedAvailability === "available"}
            onClick={() => selectStatFilter("available")}
          >
            <span className="menu-stat-icon available-icon" aria-hidden="true">✓</span>
            <span className="menu-stat-copy">
              <span>Available</span>
              <strong>{availableCount}</strong>
            </span>
          </button>

          <button
            type="button"
            className={`menu-overview-stat menu-overview-stat-button ${
              selectedCategory === "All" && selectedAvailability === "unavailable"
                ? "is-active"
                : ""
            }`}
            aria-pressed={selectedCategory === "All" && selectedAvailability === "unavailable"}
            onClick={() => selectStatFilter("unavailable")}
          >
            <span className="menu-stat-icon unavailable-icon" aria-hidden="true">−</span>
            <span className="menu-stat-copy">
              <span>Unavailable</span>
              <strong>{unavailableCount}</strong>
            </span>
          </button>

          <button
            type="button"
            className={`menu-overview-stat menu-overview-stat-button ${
              selectedCategory === "All" && selectedAvailability === "featured"
                ? "is-active"
                : ""
            }`}
            aria-pressed={selectedCategory === "All" && selectedAvailability === "featured"}
            onClick={() => selectStatFilter("featured")}
          >
            <span className="menu-stat-icon featured-icon" aria-hidden="true">✦</span>
            <span className="menu-stat-copy">
              <span>Featured</span>
              <strong>{featuredCount}</strong>
            </span>
          </button>

          <div className="menu-overview-stat">
            <span className="menu-stat-icon categories-icon" aria-hidden="true">◈</span>
            <span className="menu-stat-copy">
              <span>Categories</span>
              <strong>{categories.length - 1}</strong>
            </span>
          </div>

          <button
            type="button"
            className="add-menu-button"
            disabled={!showForm && menuWritesLocked}
            onClick={() => {
              showForm ? resetForm() : openAddForm();
            }}
          >
            {showForm ? "Cancel" : "+ Add product"}
          </button>
        </section>

        {feedback && (
          <div
            className={`admin-menu-feedback ${feedback.type}`}
            role={feedback.type === "error" ? "alert" : "status"}
          >
            <span>{feedback.message}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Dismiss message"
            >
              ×
            </button>
          </div>
        )}

        {showForm && (
          <section className="add-menu-form-section">
            <div className="form-section-heading">
              <div>
                <p className="admin-menu-eyebrow">
                  {editingId ? "EDIT PRODUCT" : "NEW PRODUCT"}
                </p>

                <h2>
                  {editingId
                    ? "Update menu item"
                    : "Add a menu item"}
                </h2>

                <p>
                  This information will appear on the customer
                  menu.
                </p>
              </div>

              <button
                type="button"
                className="close-form-button"
                onClick={resetForm}
                aria-label="Close form"
              >
                ×
              </button>
            </div>

            <form
              className="add-menu-form"
              onSubmit={handleSubmitMenuItem}
              noValidate
            >
              <div className="form-group">
                <label htmlFor="name">
                  Food or drink name
                </label>

                <input
                  id="name"
                  type="text"
                  value={name}
                  onChange={(event) =>
                    setName(event.target.value)
                  }
                  placeholder="Example: Cactus Latte"
                  disabled={menuWritesLocked || saving}
                  required
                />
              </div>

              <div className="form-group">
                <label htmlFor="category">Category</label>

                <select
                  id="category"
                  value={category}
                  onChange={(event) => {
                    const nextCategory = event.target.value;
                    setCategory(nextCategory);
                    if (
                      isSizeVariantCategory(nextCategory)
                      && !sizePrices["8oz"]
                      && price
                    ) {
                      setSizePrices((current) => ({
                        ...current,
                        "8oz": price,
                      }));
                    }
                  }}
                  disabled={menuWritesLocked || saving}
                  required
                >
                  <option value="">Select a category</option>
                  {categoryOptions.map((itemCategory) => (
                    <option value={itemCategory} key={itemCategory}>
                      {itemCategory.toUpperCase()}
                      {itemCategory === category
                        && !categories.includes(itemCategory)
                        ? " (existing category)"
                        : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className={`form-group form-group-description${isSizeVariantCategory(category) ? " form-group-wide" : ""}`}>
                <label htmlFor="description">
                  Description
                </label>

                <textarea
                  id="description"
                  value={description}
                  onChange={(event) =>
                    setDescription(event.target.value)
                  }
                  placeholder="Describe the food or drink..."
                  rows="3"
                  disabled={menuWritesLocked || saving}
                  required
                />
              </div>

              {isSizeVariantCategory(category) ? (
                drinkSizes.map((size) => (
                  <div className="form-group" key={size}>
                    <label htmlFor={`price-${size}`}>{size} Price</label>

                    <div className="price-input">
                      <span>₱</span>
                      <input
                        id={`price-${size}`}
                        type="number"
                        min="0"
                        max="1000000"
                        step="1"
                        value={sizePrices[size]}
                        onChange={(event) => {
                          const nextPrice = event.target.value;
                          setSizePrices((current) => ({
                            ...current,
                            [size]: nextPrice,
                          }));
                          if (size === "8oz") setPrice(nextPrice);
                        }}
                        placeholder="145"
                        disabled={menuWritesLocked || saving}
                        required
                      />
                    </div>
                  </div>
                ))
              ) : (
                <div className="form-group form-group-price">
                  <label htmlFor="price">Price</label>

                  <div className="price-input">
                    <span>₱</span>

                    <input
                      id="price"
                      type="number"
                      min="0"
                      max="1000000"
                      step="1"
                      value={price}
                      onChange={(event) =>
                        setPrice(event.target.value)
                      }
                      placeholder="145"
                      disabled={menuWritesLocked || saving}
                      required
                    />
                  </div>
                </div>
              )}

              <div className="form-group form-group-wide product-image-form-group">
                <div className="product-image-form-heading">
                  <span>Product Image</span>
                  <span>Optional</span>
                </div>

                <div className="product-image-form-layout">
                  <div className="product-image-source-panel">
                    <input
                      ref={imageFileInputRef}
                      className="product-image-file-input"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleImageFileChange}
                      aria-label="Upload a product image file"
                    />

                    <button
                      type="button"
                      className="product-image-upload-button"
                      onClick={() => imageFileInputRef.current?.click()}
                      disabled={menuWritesLocked || saving}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                        focusable="false"
                      >
                        <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 14.5v4A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-4" />
                      </svg>
                      Upload Image from File
                    </button>

                    <div className="product-image-url-field">
                      <label htmlFor="imageUrl">Or paste image URL (Optional)</label>
                      <input
                        id="imageUrl"
                        type="url"
                        value={imageUrlFieldValue}
                        onChange={(event) => handleImageUrlChange(event.target.value)}
                        placeholder="https://..."
                        disabled={menuWritesLocked || saving}
                      />
                    </div>

                    {selectedImageFile && (
                      <p className="product-image-file-info">
                        <strong>{selectedImageFile.name}</strong>
                        <span>{formatFileSize(selectedImageFile.size)}</span>
                      </p>
                    )}

                    {imageProcessing && (
                      <div className="product-image-processing" role="status" aria-live="polite">
                        <span className="product-image-processing-spinner" aria-hidden="true" />
                        <span>
                          <strong>Optimizing image…</strong>
                          <small>Resizing and compressing for the menu</small>
                        </span>
                        <span className="product-image-progress-track" aria-hidden="true">
                          <span />
                        </span>
                      </div>
                    )}

                    {selectedImageFile && !imageProcessing && !imageError && (
                      <p className="product-image-ready" role="status">
                        Image optimized and ready to save.
                      </p>
                    )}

                    {imageError && (
                      <p className="product-image-error" id="product-image-error" role="alert">
                        {imageError}
                      </p>
                    )}
                  </div>

                  <div className="product-image-preview-panel">
                    <div
                      ref={imagePositionPreviewRef}
                      className={`product-image-upload-preview${imagePreviewSource ? " is-adjustable" : ""}${isAdjustingImagePosition ? " is-adjusting" : ""}`}
                      role={imagePreviewSource ? "group" : undefined}
                      aria-label={imagePreviewSource
                        ? "Image framing preview. Click, drag, or use the arrow keys to position the crop."
                        : undefined}
                      tabIndex={imagePreviewSource ? 0 : undefined}
                      onPointerDown={handleImagePositionPointerDown}
                      onPointerMove={handleImagePositionPointerMove}
                      onPointerUp={handleImagePositionPointerEnd}
                      onPointerCancel={handleImagePositionPointerEnd}
                      onLostPointerCapture={handleImagePositionPointerEnd}
                      onKeyDown={handleImagePositionKeyDown}
                    >
                      {imagePreviewSource && !imagePreviewFailed ? (
                        <img
                          src={imagePreviewSource}
                          alt="Selected product preview"
                          width="800"
                          height="600"
                          loading="eager"
                          decoding="async"
                          style={{
                            objectPosition: `${imagePosition.x}% ${imagePosition.y}%`,
                          }}
                          onError={() => setImagePreviewFailed(true)}
                        />
                      ) : (
                        <div className="product-image-preview-placeholder">
                          <span aria-hidden="true">▧</span>
                          <small>
                            {imagePreviewFailed
                              ? "Image preview unavailable"
                              : "Image preview"}
                          </small>
                        </div>
                      )}
                      {imagePreviewSource && !imagePreviewFailed && (
                        <span
                          className="product-image-focal-indicator"
                          style={{
                            left: `${imagePosition.x}%`,
                            top: `${imagePosition.y}%`,
                          }}
                          aria-hidden="true"
                        />
                      )}
                    </div>

                    {imagePreviewSource && (
                      <div className="product-image-framing-controls">
                        <div className="product-image-framing-heading">
                          <strong>Adjust image framing</strong>
                          <span>{imagePosition.x}% / {imagePosition.y}%</span>
                        </div>
                        <div className="product-image-framing-presets">
                          {[
                            { label: "Top", y: 0 },
                            { label: "Center", y: 50 },
                            { label: "Bottom", y: 100 },
                          ].map(({ label, y }) => (
                            <button
                              key={label}
                              type="button"
                              className={imagePosition.y === y ? "is-selected" : ""}
                              aria-pressed={imagePosition.y === y}
                              onClick={() => setImagePosition((current) => ({
                                ...current,
                                y,
                              }))}
                            >
                              {label}
                            </button>
                          ))}
                          <button
                            type="button"
                            className="image-position-reset"
                            onClick={() => setImagePosition(DEFAULT_IMAGE_POSITION)}
                          >
                            Reset
                          </button>
                        </div>
                        <small>Drag the preview to choose the focal point.</small>
                      </div>
                    )}

                    {imagePreviewSource && (
                      <button
                        type="button"
                        className="product-image-remove-button"
                        onClick={handleRemoveImage}
                        disabled={menuWritesLocked || saving}
                      >
                        Remove image
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="form-options">
                <label className="checkbox-option">
                  <input
                    type="checkbox"
                    checked={featured}
                    onChange={(event) =>
                      setFeatured(event.target.checked)
                    }
                    disabled={menuWritesLocked || saving}
                  />

                  <span className="checkbox-box">✓</span>

                  <span>
                    <strong>Featured item</strong>
                    <small>Show in Featured today</small>
                  </span>
                </label>

                <label className="checkbox-option">
                  <input
                    type="checkbox"
                    checked={popular}
                    onChange={(event) =>
                      setPopular(event.target.checked)
                    }
                    disabled={menuWritesLocked || saving}
                  />

                  <span className="checkbox-box">✓</span>

                  <span>
                    <strong>Popular item</strong>
                    <small>Show a Popular badge</small>
                  </span>
                </label>

                <label className="checkbox-option">
                  <input
                    type="checkbox"
                    checked={available}
                    onChange={(event) =>
                      setAvailable(event.target.checked)
                    }
                    disabled={menuWritesLocked || saving}
                  />

                  <span className="checkbox-box">✓</span>

                  <span>
                    <strong>Available to order</strong>
                    <small>Customers cannot order unavailable items</small>
                  </span>
                </label>
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="cancel-form-button"
                  onClick={resetForm}
                  disabled={saving}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="save-menu-button"
                  disabled={saving || menuWritesLocked || imageProcessing || Boolean(imageError)}
                >
                  {saving
                    ? "Saving..."
                    : imageProcessing
                      ? "Preparing image..."
                    : editingId
                      ? "Update product"
                      : "Save product"}
                </button>
              </div>
            </form>
          </section>
        )}

        {loadError && (
          <section className="admin-menu-error" role="alert">
            <span>!</span>
            <p>{loadError}</p>

            <button
              type="button"
              onClick={loadMenuItems}
            >
              Try again
            </button>
          </section>
        )}

        <section className="menu-library">
          <div className="library-heading">
            <div>
              <p className="admin-menu-eyebrow">
                PRODUCT LIBRARY
              </p>

              <h2>Your menu products</h2>
            </div>

            <div className="menu-library-heading-actions">
              <div
                className="menu-image-fit-toggle"
                role="group"
                aria-label="Product image display mode"
              >
                <button
                  type="button"
                  className={imageFitMode === "contain" ? "active" : ""}
                  aria-pressed={imageFitMode === "contain"}
                  onClick={() => setImageFitMode("contain")}
                >
                  Fit Full
                </button>
                <button
                  type="button"
                  className={imageFitMode === "cover" ? "active" : ""}
                  aria-pressed={imageFitMode === "cover"}
                  onClick={() => setImageFitMode("cover")}
                >
                  Fill Frame
                </button>
              </div>
              <span className="library-count">
                {visibleItems.length} of {menuItems.length}
              </span>
            </div>
          </div>

          <div className="menu-library-toolbar">
            <div className="category-tabs">
              {categories.map((itemCategory) => {
                const itemCount = itemCategory === "All"
                  ? menuItems.length
                  : categoryCounts.get(itemCategory.trim().toLowerCase()) || 0;
                const categoryLabel = itemCategory === "All"
                  ? "All"
                  : itemCategory.toUpperCase();

                return (
                  <button
                    type="button"
                    key={itemCategory}
                    className={`category-tab ${
                      selectedCategory === itemCategory
                        ? "active"
                        : ""
                    }`}
                    onClick={() =>
                      setSelectedCategory(itemCategory)
                    }
                  >
                    <span>{categoryLabel}</span>
                    <span className="category-tab-count">{itemCount}</span>
                  </button>
                );
              })}
            </div>

            <label className="menu-search">
              <span>⌕</span>

              <input
                type="search"
                placeholder="Search products"
                value={searchTerm}
                onChange={(event) =>
                  setSearchTerm(event.target.value)
                }
              />
            </label>
            <label className="availability-filter">
              <span>Availability</span>
              <select
                value={selectedAvailability}
                onChange={(event) => setSelectedAvailability(event.target.value)}
              >
                <option value="all">All items</option>
                <option value="available">Available</option>
                <option value="unavailable">Unavailable</option>
                <option value="featured">Featured</option>
              </select>
            </label>
          </div>

          {menuItems.length === 0 ? (
            <section className="admin-menu-empty">
              <div className="empty-icon">✦</div>

              <p className="admin-menu-eyebrow">
                PRODUCT LIBRARY
              </p>

              <h2>Your menu is waiting</h2>

              <p>
                Add your first product so customers can start
                ordering.
              </p>

              <button
                type="button"
                className="add-menu-button"
                disabled={menuWritesLocked}
                onClick={openAddForm}
              >
                + Add first product
              </button>
            </section>
          ) : visibleItems.length === 0 ? (
            <section className="admin-menu-empty compact-empty">
              <div className="empty-icon">⌕</div>
              <h2>No products found</h2>
              <p>
                Try another search term or category.
              </p>
            </section>
          ) : (
            <div className="admin-menu-grid" key={selectedCategory}>
              {visibleItems.map((item) => (
                <article
                  className={`admin-menu-card ${
                    item.featured ? "featured-card" : ""
                  }`}
                  key={item.id}
                >
                  <MenuCardImage
                    key={`${item.id}-${item.imageUrl || ""}`}
                    item={item}
                    imageFitMode={imageFitMode}
                    onPreview={handleImagePreview}
                  />

                  <div className="menu-card-content">
                    <p className="menu-category">
                      {item.category || "Uncategorized"}
                    </p>

                    <h3>{item.name}</h3>

                    <p className="menu-description">
                      {item.description}
                    </p>

                    <div className="menu-card-footer">
                      <strong>
                        {formatPrice(item.price)}
                      </strong>

                      <span className="menu-item-id">
                        #{item.id.slice(0, 6)}
                      </span>
                    </div>
                    <span
                      className={`menu-availability ${
                        item.available === false ? "unavailable" : "available"
                      }`}
                    >
                      <span aria-hidden="true" />
                      {item.available === false ? "Unavailable" : "Available"}
                    </span>
                  </div>

                  <div className="menu-card-toggles">
                    <button
                      type="button"
                      className={`menu-card-toggle availability-toggle ${
                        item.available === false ? "is-unavailable" : "is-available"
                      }`}
                      aria-pressed={item.available !== false}
                      disabled={
                        menuWritesLocked
                        || updatingItemIds.has(item.id)
                        || deletingId === item.id
                      }
                      onClick={() => handleToggleMenuItem(item, "available")}
                    >
                      {updatingItemIds.has(item.id)
                        ? "Updating..."
                        : item.available === false ? "Set Available" : "Set Unavailable"}
                    </button>
                    <button
                      type="button"
                      className={`menu-card-toggle featured-toggle ${
                        item.featured ? "is-featured" : ""
                      }`}
                      aria-pressed={item.featured === true}
                      disabled={
                        menuWritesLocked
                        || updatingItemIds.has(item.id)
                        || deletingId === item.id
                      }
                      onClick={() => handleToggleMenuItem(item, "featured")}
                    >
                      {updatingItemIds.has(item.id)
                        ? "Updating..."
                        : item.featured ? "Not Featured" : "Set Featured"}
                    </button>
                  </div>

                  <div className="menu-card-actions">
                    <button
                      type="button"
                      className="edit-button"
                      disabled={
                        menuWritesLocked
                        || updatingItemIds.has(item.id)
                        || deletingId === item.id
                      }
                      onClick={() =>
                        handleEditMenuItem(item)
                      }
                    >
                      Edit
                    </button>

                    <button
                      type="button"
                      className="delete-button"
                      disabled={
                        menuWritesLocked
                        || deletingId === item.id
                        || updatingItemIds.has(item.id)
                      }
                      onClick={() =>
                        handleDeleteMenuItem(
                          item.id,
                          item.name
                        )
                      }
                    >
                      {deletingId === item.id
                        ? "Deleting..."
                        : "Delete"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
          </>
        )}
        </div>
      </div>

      <dialog
        ref={imagePreviewDialogRef}
        className="menu-image-preview-dialog"
        aria-labelledby="menu-image-preview-title"
        aria-modal="true"
        onCancel={(event) => {
          event.preventDefault();
          setPreviewItem(null);
        }}
        onClose={() => setPreviewItem(null)}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            setPreviewItem(null);
          }
        }}
      >
        {previewItem && (
          <div className="menu-image-preview-content">
            <button
              type="button"
              className="menu-image-preview-close"
              aria-label="Close image preview"
              onClick={() => setPreviewItem(null)}
            >
              ×
            </button>
            <div className="menu-image-preview-stage">
              {previewImageFailed ? (
                <div className="menu-card-image-fallback">
                  <span aria-hidden="true">☕</span>
                  <small>Image unavailable</small>
                </div>
              ) : (
                <img
                  src={previewItem.imageUrl}
                  alt={previewItem.name || "Menu item"}
                  width="800"
                  height="600"
                  loading="eager"
                  decoding="async"
                  onError={() => setPreviewImageFailed(true)}
                />
              )}
            </div>
            <div className="menu-image-preview-caption">
              <div>
                <p>{previewItem.category || "Uncategorized"}</p>
                <h2 id="menu-image-preview-title">
                  {previewItem.name || "Menu item"}
                </h2>
              </div>
              <strong>{formatPrice(previewItem.price)}</strong>
            </div>
          </div>
        )}
      </dialog>
    </main>
  );
}

export default AdminMenu;